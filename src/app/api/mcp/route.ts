import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { NextResponse } from "next/server";
import { getActor } from "@/server/auth";
import { parseToolsetsParam } from "@/server/mcp/define";
import { createMcpServer } from "@/server/mcp/server";

const maxAttachmentBytes = () => (Number(process.env.ATTACHMENT_MAX_MB) || 50) * 1024 * 1024;

export const dynamic = "force-dynamic";

const SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

function withSecurityHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function rpcError(status: number, code: number, message: string, headers?: Record<string, string>) {
  return NextResponse.json(
    { jsonrpc: "2.0", error: { code, message }, id: null },
    { status, headers: { ...SECURITY_HEADERS, ...headers } },
  );
}

function maxMcpBodyBytes(): number {
  const configured = Number(process.env.MCP_MAX_BODY_BYTES);
  if (Number.isFinite(configured) && configured > 0) return configured;
  return Math.ceil(maxAttachmentBytes() * 1.4) + 2 * 1024 * 1024;
}

async function readBoundedMcpRequest(req: Request): Promise<Request | Response> {
  const limit = maxMcpBodyBytes();
  const rawLen = req.headers.get("content-length");
  if (rawLen !== null) {
    const trimmed = rawLen.trim();
    if (!/^\d+$/.test(trimmed)) return rpcError(400, -32600, "Invalid Content-Length header");
    const len = Number(trimmed);
    if (!Number.isSafeInteger(len) || len < 0) return rpcError(400, -32600, "Invalid Content-Length header");
    if (len > limit) return rpcError(413, -32000, "Request body exceeds maximum allowed size");
  }
  if (!req.body) return req;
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
          return rpcError(413, -32000, "Request body exceeds maximum allowed size");
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return new Request(req.url, {
    method: req.method,
    headers: req.headers,
    body: new Blob(chunks as BlobPart[]),
  });
}

/** Stateless Streamable HTTP endpoint: one server + transport per request, authenticated by API key. */
export async function POST(req: Request) {
  let actor: Awaited<ReturnType<typeof getActor>>;
  try {
    actor = await getActor();
  } catch (err) {
    console.error("[mcp] auth failed", err);
    return rpcError(500, -32603, "Internal server error");
  }
  if (!actor?.viaApiKey) {
    return rpcError(401, -32001, "Missing or invalid API key. Send Authorization: Bearer <key> (create one under API Keys).", {
      "WWW-Authenticate": 'Bearer realm="engdeck"',
    });
  }
  const boundedOrErr = await readBoundedMcpRequest(req);
  if (boundedOrErr instanceof Response) return boundedOrErr;

  const url = new URL(req.url);
  const queryToolsets = url.searchParams.get("toolsets");
  const headerToolsets = req.headers.get("x-engdeck-toolsets");
  const toolsets = parseToolsetsParam(queryToolsets?.trim() ? queryToolsets : headerToolsets);

  const server = createMcpServer(actor, { toolsets });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    return withSecurityHeaders(await transport.handleRequest(boundedOrErr));
  } catch (err) {
    console.error("[mcp] request failed", err);
    return rpcError(500, -32603, "Internal server error");
  } finally {
    await server.close().catch(() => undefined);
  }
}

const notAllowed = () => rpcError(405, -32000, "Method not allowed: this server is stateless, use POST.", { Allow: "POST" });
export const GET = notAllowed;
export const DELETE = notAllowed;
