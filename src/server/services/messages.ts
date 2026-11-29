import "server-only";
import { and, desc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { isProjectScopedKey } from "../api-key-scope";
import type { Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";
import { userSummaryColumns } from "./common";

const M = schema.messages;

/** One entry per person the actor has exchanged messages with, newest first. */
export async function listConversations(actor: Actor) {
  if (isProjectScopedKey(actor.apiKeyScope)) {
    throw forbidden("Project-scoped API keys cannot access direct messages");
  }
  const me = actor.user.id;
  const rows = await db
    .select()
    .from(M)
    .where(or(eq(M.fromUserId, me), eq(M.toUserId, me)))
    .orderBy(desc(M.id))
    .limit(1000);
  const byUser = new Map<number, { last: (typeof rows)[number]; unread: number }>();
  for (const r of rows) {
    const other = r.fromUserId === me ? r.toUserId : r.fromUserId;
    if (other == null) continue;
    const entry = byUser.get(other) ?? { last: r, unread: 0 };
    if (r.toUserId === me && !r.readAt) entry.unread++;
    byUser.set(other, entry);
  }
  if (!byUser.size) return [];
  const users = await db
    .select(userSummaryColumns)
    .from(schema.users)
    .where(inArray(schema.users.id, [...byUser.keys()]));
  return users
    .map((u) => {
      const e = byUser.get(u.id)!;
      return {
        user: u,
        unread: e.unread,
        last: { id: e.last.id, body: e.last.body, createdAt: e.last.createdAt, fromMe: e.last.fromUserId === me },
      };
    })
    .sort((a, b) => b.last.id - a.last.id);
}

export type ConversationDTO = Awaited<ReturnType<typeof listConversations>>[number];

export const threadQuery = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

/** Messages with one person (oldest first). Marks their messages to the actor as read. */
export async function getThread(actor: Actor, userId: number, query: z.infer<typeof threadQuery> = { limit: 100 }) {
  if (isProjectScopedKey(actor.apiKeyScope)) {
    throw forbidden("Project-scoped API keys cannot access direct messages");
  }
  const me = actor.user.id;
  const [other] = await db.select(userSummaryColumns).from(schema.users).where(eq(schema.users.id, userId));
  if (!other) throw notFound("User");
  const where = [or(and(eq(M.fromUserId, me), eq(M.toUserId, userId)), and(eq(M.fromUserId, userId), eq(M.toUserId, me)))!];
  if (query.before) where.push(lt(M.id, query.before));
  const rows = await db
    .select()
    .from(M)
    .where(and(...where))
    .orderBy(desc(M.id))
    .limit(query.limit);
  if (actor.apiKeyScope?.mode !== "read_only") {
    await db
      .update(M)
      .set({ readAt: new Date() })
      .where(and(eq(M.fromUserId, userId), eq(M.toUserId, me), isNull(M.readAt)));
  }
  return {
    user: other,
    messages: rows.reverse().map((r) => ({ id: r.id, body: r.body, createdAt: r.createdAt, fromMe: r.fromUserId === me, readAt: r.readAt })),
  };
}

export type ThreadDTO = Awaited<ReturnType<typeof getThread>>;

export const sendMessageInput = z.object({
  toUserId: z.number().int().positive(),
  body: z.string().trim().min(1).max(5000),
});

export async function sendMessage(actor: Actor, input: z.infer<typeof sendMessageInput>) {
  if (isProjectScopedKey(actor.apiKeyScope)) {
    throw forbidden("Project-scoped API keys cannot access direct messages");
  }
  if (input.toUserId === actor.user.id) throw new ApiError("bad_request", "You cannot message yourself");
  const [to] = await db
    .select({ id: schema.users.id, isActive: schema.users.isActive })
    .from(schema.users)
    .where(eq(schema.users.id, input.toUserId));
  if (!to) throw notFound("User");
  if (!to.isActive) throw new ApiError("bad_request", "This user has been deactivated");
  const [row] = await db.insert(M).values({ fromUserId: actor.user.id, toUserId: input.toUserId, body: input.body }).returning();
  return { id: row.id, body: row.body, createdAt: row.createdAt, fromMe: true, readAt: null };
}
