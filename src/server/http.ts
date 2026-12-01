import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { checkRestApiKeyAccess } from "./api-key-scope";
import { getActor } from "./auth";
import { validateCsrfRequest } from "./csrf";
import { ApiError, forbidden, mapDbError } from "./errors";

export function ok<T>(data: T, init?: ResponseInit & { meta?: Record<string, unknown> }) {
  const { meta, ...rest } = init ?? {};
  return NextResponse.json(meta ? { data, meta } : { data }, rest);
}

export function created<T>(data: T) {
  return ok(data, { status: 201 });
}

export function noContent() {
  return new NextResponse(null, { status: 204 });
}

function errorResponse(err: unknown) {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message, details: err.details } },
      { status: err.status },
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "validation_failed",
          message: "Request validation failed",
          details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      { status: 422 },
    );
  }
  const dbErr = mapDbError(err);
  if (dbErr) {
    return NextResponse.json(
      { error: { code: dbErr.code, message: dbErr.message, details: dbErr.details } },
      { status: dbErr.status },
    );
  }
  console.error("[api] unhandled error", err);
  return NextResponse.json({ error: { code: "internal", message: "Internal server error" } }, { status: 500 });
}

type Ctx<P> = { params: Promise<P> };

/** Wraps a route handler with uniform JSON error handling. */
export function route<P = Record<string, string>>(
  fn: (req: NextRequest, params: P) => Promise<Response>,
) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      const csrfError = validateCsrfRequest(req);
      if (csrfError) throw forbidden(csrfError);
      if (req.headers.get("authorization")?.toLowerCase().startsWith("bearer ")) {
        const actor = await getActor();
        if (actor?.apiKeyScope) {
          const reason = checkRestApiKeyAccess(req.method, req.nextUrl.pathname, actor.apiKeyScope);
          if (reason) throw forbidden(reason);
        }
      }
      return await fn(req, (await ctx.params) as P);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export async function parseBody<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new ApiError("bad_request", "Request body must be valid JSON");
  }
  return schema.parse(json);
}

export function parseQuery<T>(req: NextRequest, schema: ZodType<T>): T {
  return schema.parse(Object.fromEntries(req.nextUrl.searchParams));
}

const MAX_PG_INT = 2_147_483_647;

export function intParam(value: string, name = "id") {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > MAX_PG_INT) throw new ApiError("bad_request", `Invalid ${name}`);
  return n;
}

/**
 * Parses multipart form data while enforcing a strict byte ceiling before buffering into memory.
 * Checks `Content-Length` up front and also counts streamed bytes for chunked requests.
 */
export async function readLimitedFormData(
  req: Request,
  maxFileBytes: number,
  overheadBytes = 64 * 1024,
): Promise<FormData> {
  const limit = maxFileBytes + overheadBytes;
  const maxMb = Math.round(maxFileBytes / 1048576);
  const tooLarge = () =>
    new ApiError("payload_too_large", `Upload exceeds maximum allowed size of ${maxMb} MB`, { code: "too_large" });

  const rawLen = req.headers.get("content-length");
  if (rawLen !== null) {
    const trimmed = rawLen.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new ApiError("bad_request", "Invalid Content-Length header");
    }
    const len = Number(trimmed);
    if (!Number.isSafeInteger(len) || len < 0) {
      throw new ApiError("bad_request", "Invalid Content-Length header");
    }
    if (len > limit) throw tooLarge();
  }

  if (!req.body) {
    return req.formData().catch(() => {
      throw new ApiError("bad_request", "Expected multipart/form-data");
    });
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > limit) {
          await reader.cancel().catch(() => undefined);
          throw tooLarge();
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const contentType = req.headers.get("content-type") ?? "";
  return new Response(new Blob(chunks as BlobPart[]), {
    headers: contentType ? { "content-type": contentType } : undefined,
  })
    .formData()
    .catch(() => {
      throw new ApiError("bad_request", "Expected multipart/form-data");
    });
}
