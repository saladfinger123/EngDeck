import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { db, schema } from "@/db";
import type { User } from "@/db/schema";
import { isProjectScopedKey, normalizeAccessMode, type ApiKeyScope } from "./api-key-scope";
import { isCookieSecure } from "./csrf";
import { ApiError } from "./errors";
import { extractClientIp } from "./login-rate-limit";

export { isCookieSecure };

export const SESSION_COOKIE = "pj_session";
const SESSION_TTL_DAYS = 30;

export type Actor = {
  user: User;
  /** True when the request was authenticated with an API key (agent / integration). */
  viaApiKey: boolean;
  apiKeyScope?: ApiKeyScope;
};

export const isAdmin = (actor: Actor) =>
  actor.user.role === "super_admin" &&
  (!actor.apiKeyScope || (actor.apiKeyScope.mode === "full" && !isProjectScopedKey(actor.apiKeyScope)));

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export async function createSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400_000);
  const h = await headers();
  await db.insert(schema.sessions).values({
    id: sha256(token),
    userId,
    expiresAt,
    userAgent: h.get("user-agent")?.slice(0, 500),
    ip: (() => { const v = extractClientIp(h); return v === "unknown" ? null : v.slice(0, 64); })(),
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isCookieSecure(),
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(schema.sessions).where(eq(schema.sessions.id, sha256(token)));
  jar.delete(SESSION_COOKIE);
}

async function userFromSession(token: string) {
  const [row] = await db
    .select({ user: schema.users })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.id, sha256(token)), gt(schema.sessions.expiresAt, new Date())))
    .limit(1);
  if (!row || !row.user.isActive) return null;
  return row.user;
}

const LAST_USED_TTL_MS = 5 * 60_000;
const LAST_USED_MAX_ENTRIES = 2000;

export function createLastUsedThrottle(ttlMs = LAST_USED_TTL_MS, maxEntries = LAST_USED_MAX_ENTRIES) {
  const seen = new Map<number, number>();
  return {
    shouldUpdate(keyId: number, now = Date.now()): boolean {
      const prev = seen.get(keyId);
      if (prev !== undefined && now - prev < ttlMs) return false;
      if (seen.size >= maxEntries) {
        for (const [k, ts] of seen) {
          if (now - ts >= ttlMs) seen.delete(k);
        }
        if (seen.size >= maxEntries) {
          const oldest = seen.keys().next().value;
          if (oldest !== undefined) seen.delete(oldest);
        }
      }
      seen.delete(keyId);
      seen.set(keyId, now);
      return true;
    },
    size: () => seen.size,
    clear: () => seen.clear(),
  };
}

const apiKeyLastUsedThrottle = createLastUsedThrottle();

async function userFromApiKey(key: string) {
  const [row] = await db
    .select({
      user: schema.users,
      keyId: schema.apiKeys.id,
      accessMode: schema.apiKeys.accessMode,
      allowedProjectIds: schema.apiKeys.allowedProjectIds,
    })
    .from(schema.apiKeys)
    .innerJoin(schema.users, eq(schema.users.id, schema.apiKeys.userId))
    .where(
      and(
        eq(schema.apiKeys.keyHash, sha256(key)),
        isNull(schema.apiKeys.revokedAt),
        or(isNull(schema.apiKeys.expiresAt), gt(schema.apiKeys.expiresAt, new Date())),
      ),
    )
    .limit(1);
  if (!row || !row.user.isActive) return null;
  if (apiKeyLastUsedThrottle.shouldUpdate(row.keyId)) {
    void db
      .update(schema.apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(schema.apiKeys.id, row.keyId))
      .execute()
      .catch((err) => console.error("[auth] failed to update lastUsedAt", err));
  }
  return {
    user: row.user,
    scope: {
      mode: normalizeAccessMode(row.accessMode),
      allowedProjectIds: row.allowedProjectIds?.length ? row.allowedProjectIds : null,
    } satisfies ApiKeyScope,
  };
}

/** Resolves the caller from `Authorization: Bearer <api key>` or the session cookie. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const h = await headers();
  const auth = h.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) {
    const resolved = await userFromApiKey(auth.slice(7).trim());
    return resolved ? { user: resolved.user, viaApiKey: true, apiKeyScope: resolved.scope } : null;
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const user = await userFromSession(token);
  return user ? { user, viaApiKey: false } : null;
});

export async function requireActor() {
  const actor = await getActor();
  if (!actor) throw new ApiError("unauthorized", "Authentication required");
  return actor;
}

export async function requireAdmin() {
  const actor = await requireActor();
  if (!isAdmin(actor)) throw new ApiError("forbidden", "Administrator role required");
  return actor;
}
