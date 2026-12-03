import "server-only";
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import { dedupeCommentNotificationRecipients, formatCommentExcerpt } from "@/lib/comment-tokens";
import { z } from "zod";
import { db, schema } from "@/db";
import type { NotificationPrefs } from "@/db/schema";
import { isProjectScopedKey } from "../api-key-scope";
import type { Actor } from "../auth";
import { userSummaryColumns, type DbOrTx } from "./common";
import { visibleProjectIds } from "./projects";

const N = schema.notifications;

export const NOTIFICATION_TYPES = [
  "task_assigned",
  "task_review",
  "task_commented",
  "comment_mentioned",
  "comment_replied",
  "task_follow_up",
  "handoff_received",
  "handoff_accepted",
  "handoff_rejected",
  "doc_updated",
] as const;

export const NOTIFICATION_CATEGORIES = {
  mentions: ["comment_mentioned", "comment_replied"],
  tasks: ["task_assigned", "task_review", "task_commented", "task_follow_up"],
  handoffs: ["handoff_received", "handoff_accepted", "handoff_rejected"],
  docs: ["doc_updated"],
} as const satisfies Record<string, readonly NotificationType[]>;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export function filterNotificationRecipients<T extends { id: number; notificationPrefs?: NotificationPrefs | null }>(
  users: T[],
  type: NotificationType,
): T[] {
  return users.filter((u) => {
    const disabled = u.notificationPrefs?.disabledTypes;
    return !Array.isArray(disabled) || !disabled.includes(type);
  });
}

/** Notifies each user except the actor. Inactive users and users who disabled this type are skipped. */
export async function notify(
  tx: DbOrTx,
  actor: Actor,
  entry: {
    userIds: (number | null | undefined)[];
    type: NotificationType;
    entityType: (typeof schema.entityType.enumValues)[number];
    entityId: number;
    data: Record<string, unknown>;
  },
) {
  const ids = [...new Set(entry.userIds.filter((v): v is number => typeof v === "number" && v !== actor.user.id))];
  if (!ids.length) return;
  const active = await tx
    .select({ id: schema.users.id, notificationPrefs: schema.users.notificationPrefs })
    .from(schema.users)
    .where(and(inArray(schema.users.id, ids), eq(schema.users.isActive, true)));
  const recipients = filterNotificationRecipients(active, entry.type);
  if (!recipients.length) return;
  await tx.insert(N).values(
    recipients.map((u) => ({
      userId: u.id,
      actorId: actor.user.id,
      type: entry.type,
      entityType: entry.entityType,
      entityId: entry.entityId,
      data: { ...entry.data, viaAgent: actor.viaApiKey },
    })),
  );
}

async function taskRef(tx: DbOrTx, taskId: number) {
  const [t] = await tx
    .select({ number: schema.tasks.number, title: schema.tasks.title, key: schema.projects.key })
    .from(schema.tasks)
    .innerJoin(schema.projects, eq(schema.projects.id, schema.tasks.projectId))
    .where(eq(schema.tasks.id, taskId));
  return t ? { taskKey: `${t.key}-${t.number}`, title: t.title } : null;
}

/** Tells new assignees / reviewers that a task landed on their plate. */
export async function notifyTaskPeople(tx: DbOrTx, actor: Actor, taskId: number, people: { assigneeId?: number | null; reviewerId?: number | null }) {
  if (!people.assigneeId && !people.reviewerId) return;
  const data = await taskRef(tx, taskId);
  if (!data) return;
  if (people.assigneeId) await notify(tx, actor, { userIds: [people.assigneeId], type: "task_assigned", entityType: "task", entityId: taskId, data });
  if (people.reviewerId) await notify(tx, actor, { userIds: [people.reviewerId], type: "task_review", entityType: "task", entityId: taskId, data });
}

/** Tells mentioned users, replied comment author, and task watchers about a new comment (deduplicated). */
export async function notifyTaskComment(
  tx: DbOrTx,
  actor: Actor,
  taskId: number,
  body: string,
  opts?: { commentId?: number; mentionedUserIds?: number[]; replyAuthorId?: number | null },
) {
  const [t] = await tx
    .select({ a: schema.tasks.assigneeId, r: schema.tasks.reviewerId, c: schema.tasks.creatorId })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, taskId));
  const data = await taskRef(tx, taskId);
  if (!t || !data) return;
  const payload = {
    ...data,
    ...(opts?.commentId ? { commentId: opts.commentId } : {}),
    excerpt: formatCommentExcerpt(body, 140),
  };
  const buckets = dedupeCommentNotificationRecipients({
    actorId: actor.user.id,
    mentionedUserIds: opts?.mentionedUserIds ?? [],
    replyAuthorId: opts?.replyAuthorId,
    watcherIds: [t.a, t.r, t.c],
  });
  if (buckets.mentioned.length) {
    await notify(tx, actor, {
      userIds: buckets.mentioned,
      type: "comment_mentioned",
      entityType: "task",
      entityId: taskId,
      data: payload,
    });
  }
  if (buckets.replied.length) {
    await notify(tx, actor, {
      userIds: buckets.replied,
      type: "comment_replied",
      entityType: "task",
      entityId: taskId,
      data: payload,
    });
  }
  if (buckets.commented.length) {
    await notify(tx, actor, {
      userIds: buckets.commented,
      type: "task_commented",
      entityType: "task",
      entityId: taskId,
      data: payload,
    });
  }
}

/** Tells the assignee, reviewer and creator about a new follow-up record. */
export async function notifyTaskFollowUp(tx: DbOrTx, actor: Actor, taskId: number, summary: string) {
  const [t] = await tx
    .select({ a: schema.tasks.assigneeId, r: schema.tasks.reviewerId, c: schema.tasks.creatorId })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, taskId));
  const data = await taskRef(tx, taskId);
  if (!t || !data) return;
  await notify(tx, actor, {
    userIds: [t.a, t.r, t.c],
    type: "task_follow_up",
    entityType: "task",
    entityId: taskId,
    data: { ...data, excerpt: summary.replace(/\s+/g, " ").slice(0, 140) },
  });
}

export const listNotificationsQuery = z.object({
  unread: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  category: z.enum(["all", "mentions", "tasks", "handoffs", "docs"]).optional(),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

function scopedNotificationCondition(allowedIds: number[]) {
  const taskMatch = and(
    eq(N.entityType, "task"),
    inArray(
      N.entityId,
      db.select({ id: schema.tasks.id }).from(schema.tasks).where(inArray(schema.tasks.projectId, allowedIds)),
    ),
  );
  const docMatch = and(
    eq(N.entityType, "doc"),
    inArray(
      N.entityId,
      db
        .select({ id: schema.docs.id })
        .from(schema.docs)
        .where(and(eq(schema.docs.scope, "project"), inArray(schema.docs.projectId, allowedIds))),
    ),
  );
  const projectMatch = and(eq(N.entityType, "project"), inArray(N.entityId, allowedIds));
  return or(taskMatch, docMatch, projectMatch)!;
}

export async function listNotifications(actor: Actor, query: z.infer<typeof listNotificationsQuery>) {
  const projectScoped = isProjectScopedKey(actor.apiKeyScope);
  const allowedIds = projectScoped ? ((await visibleProjectIds(actor)) ?? []) : null;
  if (allowedIds && allowedIds.length === 0) return [];
  const where = [eq(N.userId, actor.user.id)];
  if (allowedIds) where.push(scopedNotificationCondition(allowedIds));
  if (query.category && query.category !== "all") {
    where.push(inArray(N.type, [...NOTIFICATION_CATEGORIES[query.category]]));
  }
  if (query.unread) where.push(isNull(N.readAt));
  if (query.before) where.push(lt(N.id, query.before));
  const rows = await db
    .select({ n: N, actor: userSummaryColumns })
    .from(N)
    .leftJoin(schema.users, eq(schema.users.id, N.actorId))
    .where(and(...where))
    .orderBy(desc(N.id))
    .limit(query.limit);
  const taskIds = [...new Set(rows.filter((r) => r.n.entityType === "task").map((r) => r.n.entityId).filter((id): id is number => id != null))];
  const docIds = [...new Set(rows.filter((r) => r.n.entityType === "doc").map((r) => r.n.entityId).filter((id): id is number => id != null))];
  const [taskRows, docRows] = await Promise.all([
    taskIds.length
      ? db.select({ id: schema.tasks.id, deletedAt: schema.tasks.deletedAt }).from(schema.tasks).where(inArray(schema.tasks.id, taskIds))
      : [],
    docIds.length
      ? db.select({ id: schema.docs.id, deletedAt: schema.docs.deletedAt }).from(schema.docs).where(inArray(schema.docs.id, docIds))
      : [],
  ]);
  const taskMap = new Map(taskRows.map((t) => [t.id, t.deletedAt]));
  const docMap = new Map(docRows.map((d) => [d.id, d.deletedAt]));

  return rows.map((r) => {
    const eid = r.n.entityId;
    const targetDeleted =
      r.n.entityType === "task"
        ? eid == null || !taskMap.has(eid) || taskMap.get(eid) != null
        : r.n.entityType === "doc"
          ? eid == null || !docMap.has(eid) || docMap.get(eid) != null
          : false;
    return {
      id: r.n.id,
      type: r.n.type as NotificationType,
      entityType: r.n.entityType,
      entityId: r.n.entityId,
      data: (r.n.data ?? {}) as Record<string, string | number | boolean | null>,
      readAt: r.n.readAt,
      createdAt: r.n.createdAt,
      actor: r.actor,
      targetDeleted,
    };
  });
}

export type NotificationDTO = Awaited<ReturnType<typeof listNotifications>>[number];

export const markReadInput = z.object({
  ids: z.array(z.number().int().positive()).max(500).optional(),
  all: z.boolean().optional(),
  unread: z.boolean().optional(),
});

export async function markNotificationsRead(actor: Actor, input: z.infer<typeof markReadInput>) {
  const projectScoped = isProjectScopedKey(actor.apiKeyScope);
  const allowedIds = projectScoped ? ((await visibleProjectIds(actor)) ?? []) : null;
  if (allowedIds && allowedIds.length === 0) return;
  if (input.unread) {
    if (!input.ids?.length) return;
    const where = [eq(N.userId, actor.user.id), isNotNull(N.readAt), inArray(N.id, input.ids)];
    if (allowedIds) where.push(scopedNotificationCondition(allowedIds));
    await db.update(N).set({ readAt: null }).where(and(...where));
    return;
  }
  const where = [eq(N.userId, actor.user.id), isNull(N.readAt)];
  if (allowedIds) where.push(scopedNotificationCondition(allowedIds));
  if (!input.all) {
    if (!input.ids?.length) return;
    where.push(inArray(N.id, input.ids));
  }
  await db.update(N).set({ readAt: new Date() }).where(and(...where));
}

export async function unreadCounts(actor: Actor) {
  const projectScoped = isProjectScopedKey(actor.apiKeyScope);
  const allowedIds = projectScoped ? ((await visibleProjectIds(actor)) ?? []) : null;
  if (allowedIds && allowedIds.length === 0) {
    return { notifications: 0, messages: 0, total: 0 };
  }
  const notifWhere = [eq(N.userId, actor.user.id), isNull(N.readAt)];
  if (allowedIds) notifWhere.push(scopedNotificationCondition(allowedIds));
  const [[n], msgRows] = await Promise.all([
    db.select({ n: count() }).from(N).where(and(...notifWhere)),
    projectScoped
      ? Promise.resolve([{ n: 0 }])
      : db
          .select({ n: count() })
          .from(schema.messages)
          .where(and(eq(schema.messages.toUserId, actor.user.id), isNull(schema.messages.readAt))),
  ]);
  const notificationsCount = Number(n.n);
  const messagesCount = projectScoped ? 0 : Number(msgRows[0]?.n ?? 0);
  return { notifications: notificationsCount, messages: messagesCount, total: notificationsCount + messagesCount };
}
