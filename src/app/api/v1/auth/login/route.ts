import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createSession } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { checkLoginRateLimit, clearLoginFailures, recordLoginFailure } from "@/server/login-rate-limit";
import { authenticate, getUser } from "@/server/services/users";
import { LOCALE_COOKIE } from "@/i18n/config";

const input = z.object({ username: z.string().min(1), password: z.string().min(1) });

function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

export const POST = route(async (req) => {
  const { username, password } = await parseBody(req, input);
  const ip = clientIp(req);
  const limit = checkLoginRateLimit(ip, username);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: { code: "rate_limited", message: "Too many login attempts. Please try again later." } },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }
  let user;
  try {
    user = await authenticate(username, password);
  } catch (err) {
    recordLoginFailure(ip, username);
    throw err;
  }
  clearLoginFailures(ip, username);
  await createSession(user.id);
  if (user.locale) (await cookies()).set(LOCALE_COOKIE, user.locale, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  return ok(await getUser(user.id));
});
