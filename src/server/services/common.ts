import "server-only";
import { db, schema, type Tx } from "@/db";
import type { FieldChange } from "@/db/schema";
import type { Actor } from "../auth";
import { enqueueWebhookEvent } from "../webhooks/dispatch";

export type DbOrTx = typeof db | Tx;

export type UserSummary = {
  id: number;
  username: string;
  displayName: string;
  avatarColor: string | null;
};

export const userSummaryColumns = {
  id: schema.users.id,
  username: schema.users.username,
  displayName: schema.users.displayName,
  avatarColor: schema.users.avatarColor,
};

/** Local calendar date as `YYYY-MM-DD`, offset by N days. */
export function isoDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export async function logChange(
  tx: DbOrTx,
  actor: Actor,
  entry: {
    entityType: (typeof schema.entityType.enumValues)[number];
    entityId: number;
    projectId?: number | null;
    action: string;
    changes?: FieldChange[];
    meta?: Record<string, unknown>;
  },
) {
  await tx.insert(schema.changeLogs).values({
    ...entry,
    projectId: entry.projectId ?? null,
    changes: entry.changes ?? [],
    actorId: actor.user.id,
    viaAgent: actor.viaApiKey,
  });
  await enqueueWebhookEvent(tx, {
    ...entry,
    projectId: entry.projectId ?? null,
    changes: entry.changes ?? [],
    actor: { id: actor.user.id, username: actor.user.username, displayName: actor.user.displayName },
    viaAgent: actor.viaApiKey,
  });
}

export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function pageParams(page?: number, pageSize?: number) {
  const size = Math.min(Math.max(pageSize ?? 50, 1), 200);
  const p = Math.max(page ?? 1, 1);
  return { limit: size, offset: (p - 1) * size, page: p, pageSize: size };
}
