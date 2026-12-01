export type ErrorCode =
  | "bad_request"
  | "validation_failed"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "internal";

const statusByCode: Record<ErrorCode, number> = {
  bad_request: 400,
  validation_failed: 422,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  payload_too_large: 413,
  internal: 500,
};

export class ApiError extends Error {
  code: ErrorCode;
  details?: unknown;
  constructor(code: ErrorCode, message?: string, details?: unknown) {
    super(message ?? code);
    this.code = code;
    this.details = details;
  }
  get status() {
    return statusByCode[this.code];
  }
}

export const notFound = (what = "Resource") => new ApiError("not_found", `${what} not found`);
export const forbidden = (message = "You do not have permission to perform this action") =>
  new ApiError("forbidden", message);
export const conflict = (message: string) => new ApiError("conflict", message);

/** Maps PostgreSQL integrity constraint violations (including DrizzleQueryError.cause) to ApiError. */
export function mapDbError(err: unknown): ApiError | null {
  let cur: unknown = err;
  for (let i = 0; i < 5 && cur && typeof cur === "object"; i++) {
    const code = (cur as { code?: unknown }).code;
    if (code === "23505") {
      return new ApiError("conflict", "A conflicting record already exists");
    }
    if (code === "23503") {
      return new ApiError("bad_request", "Referenced record does not exist or is in use");
    }
    if (code === "22003" || code === "22008") {
      return new ApiError("bad_request", "Invalid numeric or date value");
    }
    cur = (cur as { cause?: unknown }).cause;
  }
  return null;
}
