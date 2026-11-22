export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export type ApiOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  priority?: RequestInit["priority"];
  timeoutMs?: number;
};

/** Calls the `/api/v1` REST API with the session cookie and unwraps `{ data }`. */
export async function api<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const timeoutSignal = opts.timeoutMs !== undefined ? AbortSignal.timeout(opts.timeoutMs) : undefined;
  const signal =
    opts.signal && timeoutSignal
      ? AbortSignal.any([opts.signal, timeoutSignal])
      : opts.signal ?? timeoutSignal;

  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
      headers: opts.body === undefined ? undefined : { "content-type": "application/json" },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal,
      priority: opts.priority,
      credentials: "same-origin",
    });
  } catch (err) {
    throw new ApiClientError(0, "network", "Network error", undefined, { cause: err });
  }
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const e = json?.error ?? {};
    throw new ApiClientError(res.status, e.code ?? "internal", e.message ?? res.statusText, e.details);
  }
  return json?.data as T;
}
