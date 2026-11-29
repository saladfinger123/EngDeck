const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const MULTIPART_UPLOAD_ROUTE_RE =
  /^\/api\/v1\/(?:docs\/\d+\/attachments|tasks\/[^/]+\/attachments|tasks\/import|users\/import)$/;

export function isCookieSecure(env: Record<string, string | undefined> = process.env): boolean {
  const flag = env.COOKIE_SECURE?.trim().toLowerCase();
  if (flag === "false") return false;
  if (flag === "true") return true;
  return (env.APP_URL ?? "").trim().toLowerCase().startsWith("https://");
}

export type CsrfRequestLike = {
  method: string;
  headers: Pick<Headers, "get">;
  nextUrl?: { pathname: string; protocol?: string };
  url?: string;
  cookies?: { get(name: string): { value: string } | undefined };
};

function resolveExpectedOrigin(req: CsrfRequestLike, env: Record<string, string | undefined>): string | null {
  const appUrl = env.APP_URL?.trim();
  if (appUrl) {
    try {
      return new URL(appUrl).origin;
    } catch {
      return null;
    }
  }
  const xfProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const xfHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = xfHost || req.headers.get("host")?.trim();
  let reqProto = req.nextUrl?.protocol?.replace(/:$/, "");
  if (!reqProto && req.url) {
    try {
      reqProto = new URL(req.url).protocol.replace(/:$/, "");
    } catch {
      reqProto = undefined;
    }
  }
  const proto = xfProto || reqProto || "http";
  if (!host) return null;
  try {
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return null;
  }
}

function hasSessionCookie(req: CsrfRequestLike): boolean {
  if (req.cookies?.get("pj_session")?.value) return true;
  const cookieHeader = req.headers.get("cookie") ?? "";
  const match = /(?:^|;\s*)pj_session=([^;]*)/.exec(cookieHeader);
  return Boolean(match && match[1].trim().length > 0);
}

export function validateCsrfRequest(
  req: CsrfRequestLike,
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (SAFE_METHODS.has(req.method.toUpperCase())) return null;
  if (req.headers.get("authorization")?.toLowerCase().startsWith("bearer ")) return null;

  const secFetchSite = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin") {
    return "Cross-site request blocked";
  }

  const origin = req.headers.get("origin")?.trim();
  if (origin) {
    let parsedOrigin: string | null = null;
    try {
      const u = new URL(origin);
      parsedOrigin = u.origin === "null" ? null : u.origin;
    } catch {
      parsedOrigin = null;
    }
    const expectedOrigin = resolveExpectedOrigin(req, env);
    if (!parsedOrigin || !expectedOrigin || parsedOrigin !== expectedOrigin) {
      return "Origin mismatch";
    }
  }

  if (hasSessionCookie(req) && !origin && !secFetchSite) {
    return "Missing Origin or Sec-Fetch-Site header";
  }

  const ct = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (ct === "application/json") return null;

  const pathname = req.nextUrl?.pathname ?? (req.url ? new URL(req.url, "http://localhost").pathname : "");
  if (ct === "multipart/form-data" && MULTIPART_UPLOAD_ROUTE_RE.test(pathname)) {
    return null;
  }

  if (ct === "") {
    const cl = req.headers.get("content-length")?.trim();
    const te = req.headers.get("transfer-encoding")?.trim();
    if ((!cl || cl === "0") && !te) return null;
  }

  return "Unsupported Content-Type";
}
