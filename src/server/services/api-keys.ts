import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { API_KEY_ACCESS_MODES, normalizeAccessMode } from "../api-key-scope";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";
import { userSummaryColumns } from "./common";

const K = schema.apiKeys;

export const API_KEY_PREFIX = "pj_";

function assertInteractive(actor: Actor) {
  if (actor.viaApiKey) throw forbidden("API keys cannot be managed with an API key");
}

export const listApiKeysQuery = z.object({ all: z.enum(["true", "false"]).optional() });

const apiKeyColumns = {
  id: K.id,
  name: K.name,
  prefix: K.prefix,
  accessMode: K.accessMode,
  allowedProjectIds: K.allowedProjectIds,
  lastUsedAt: K.lastUsedAt,
  expiresAt: K.expiresAt,
  revokedAt: K.revokedAt,
  createdAt: K.createdAt,
  user: userSummaryColumns,
};

function toApiKeyDTO<T extends { revokedAt: Date | null; expiresAt: Date | null; accessMode: string; allowedProjectIds: number[] | null }>(row: T, now: number) {
  return {
    ...row,
    accessMode: normalizeAccessMode(row.accessMode),
    allowedProjectIds: row.allowedProjectIds?.length ? row.allowedProjectIds : null,
    status: row.revokedAt ? ("revoked" as const) : row.expiresAt && row.expiresAt.getTime() <= now ? ("expired" as const) : ("active" as const),
  };
}

export async function listApiKeys(actor: Actor, opts: { all?: boolean } = {}) {
  assertInteractive(actor);
  const showAll = opts.all && isAdmin(actor);
  const rows = await db
    .select(apiKeyColumns)
    .from(K)
    .innerJoin(schema.users, eq(schema.users.id, K.userId))
    .where(showAll ? undefined : eq(K.userId, actor.user.id))
    .orderBy(isNull(K.revokedAt), desc(K.createdAt));
  const now = Date.now();
  return rows
    .map((r) => toApiKeyDTO(r, now))
    .sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active"));
}

export type ApiKeyDTO = Awaited<ReturnType<typeof listApiKeys>>[number];

export const createApiKeyInput = z.object({
  name: z.string().trim().min(1).max(120),
  /** Days until expiry; omit or null for a key that never expires. */
  expiresInDays: z.number().int().min(1).max(3650).nullish(),
  /** Admins may bind the key to another (e.g. service) user. */
  userId: z.number().int().positive().optional(),
  accessMode: z.enum(API_KEY_ACCESS_MODES).default("standard"),
  allowedProjectIds: z.array(z.number().int().positive()).nullish(),
});

export async function createApiKey(actor: Actor, input: z.infer<typeof createApiKeyInput>) {
  assertInteractive(actor);
  const userId = input.userId ?? actor.user.id;
  if (userId !== actor.user.id) {
    if (!isAdmin(actor)) throw forbidden("Only administrators can create keys for other users");
    const [u] = await db.select({ isActive: schema.users.isActive }).from(schema.users).where(eq(schema.users.id, userId));
    if (!u) throw notFound("User");
    if (!u.isActive) throw new ApiError("bad_request", "Cannot create a key for a deactivated user");
  }
  const allowedProjectIds = input.allowedProjectIds?.length ? Array.from(new Set(input.allowedProjectIds)) : null;
  const secret = API_KEY_PREFIX + randomBytes(24).toString("base64url");
  const [row] = await db
    .insert(K)
    .values({
      userId,
      name: input.name,
      prefix: secret.slice(0, 10),
      keyHash: createHash("sha256").update(secret).digest("hex"),
      accessMode: input.accessMode,
      allowedProjectIds,
      expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86400_000) : null,
    })
    .returning({ id: K.id });
  const [createdRow] = await db
    .select(apiKeyColumns)
    .from(K)
    .innerJoin(schema.users, eq(schema.users.id, K.userId))
    .where(eq(K.id, row.id));
  const key = toApiKeyDTO(createdRow, Date.now());
  // The plaintext secret is only ever returned here.
  return { ...key, secret };
}

export async function revokeApiKey(actor: Actor, id: number) {
  assertInteractive(actor);
  const [row] = await db.select({ userId: K.userId, revokedAt: K.revokedAt }).from(K).where(eq(K.id, id));
  if (!row || (row.userId !== actor.user.id && !isAdmin(actor))) throw notFound("API key");
  if (row.revokedAt) return;
  await db.update(K).set({ revokedAt: new Date() }).where(and(eq(K.id, id), isNull(K.revokedAt)));
}
