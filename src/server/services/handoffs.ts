import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db, schema } from "@/db";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";
import { logChange, type UserSummary } from "./common";
import { notify } from "./notifications";
import { assertCanEditContent, memberRole } from "./projects";
import { htmlText } from "./rich-text";
import { taskIdFor } from "./tasks";

const H = schema.handoffs;
const fromUser = alias(schema.users, "handoff_from");
const toUser = alias(schema.users, "handoff_to");
const summary = <U extends typeof fromUser | typeof toUser>(u: U) => ({ id: u.id, username: u.username, displayName: u.displayName, avatarColor: u.avatarColor });

export async function listHandoffs(actor: Actor, taskRef: string | number) {
  const { id } = await taskIdFor(actor, taskRef);
  const rows = await db
    .select({ h: H, from: summary(fromUser), to: summary(toUser) })
    .from(H)
    .leftJoin(fromUser, eq(fromUser.id, H.fromUserId))
    .leftJoin(toUser, eq(toUser.id, H.toUserId))
    .where(eq(H.taskId, id))
    .orderBy(asc(H.round));
  return rows.map((r) => ({
    id: r.h.id,
    taskId: r.h.taskId,
    round: r.h.round,
    content: r.h.content,
    status: r.h.status,
    respondedAt: r.h.respondedAt,
    createdAt: r.h.createdAt,
    from: r.from?.id ? (r.from as UserSummary) : null,
    to: r.to?.id ? (r.to as UserSummary) : null,
    canRespond: r.h.status === "pending" && (r.h.toUserId === actor.user.id || isAdmin(actor)),
    canWithdraw: r.h.status === "pending" && r.h.fromUserId === actor.user.id,
  }));
}

export type HandoffDTO = Awaited<ReturnType<typeof listHandoffs>>[number];

export const createHandoffInput = z.object({
  toUserId: z.number().int().positive(),
  content: z.string().trim().min(1).max(100_000),
});

async function taskInfo(taskId: number) {
  const [t] = await db
    .select({ title: schema.tasks.title, number: schema.tasks.number, key: schema.projects.key, assigneeId: schema.tasks.assigneeId })
    .from(schema.tasks)
    .innerJoin(schema.projects, eq(schema.projects.id, schema.tasks.projectId))
    .where(eq(schema.tasks.id, taskId));
  return { ...t, taskKey: `${t.key}-${t.number}` };
}

export async function createHandoff(actor: Actor, taskRef: string | number, input: z.infer<typeof createHandoffInput>) {
  const { id, projectId } = await taskIdFor(actor, taskRef, { edit: true });
  if (input.toUserId === actor.user.id) throw new ApiError("bad_request", "You cannot hand a task over to yourself");
  if (!htmlText(input.content).trim()) throw new ApiError("validation_failed", "Content is required", [{ path: "content" }]);
  const role = await memberRole(projectId, input.toUserId);
  if (!role || role === "viewer") throw new ApiError("bad_request", "The recipient must be a project member who can edit tasks");
  const info = await taskInfo(id);
  const [recipient] = await db.select({ name: schema.users.displayName }).from(schema.users).where(eq(schema.users.id, input.toUserId));

  await db.transaction(async (tx) => {
    const lockedTask = await tx.execute(sql`select id from tasks where id = ${id} and deleted_at is null for update`);
    if (!lockedTask.length) throw notFound("Task");
    const [pending] = await tx.select({ id: H.id }).from(H).where(and(eq(H.taskId, id), eq(H.status, "pending")));
    if (pending) throw new ApiError("conflict", "This task already has a pending handover");
    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${H.round}), 0) + 1` })
      .from(H)
      .where(eq(H.taskId, id));
    const [row] = await tx
      .insert(H)
      .values({ taskId: id, round: Number(next), fromUserId: actor.user.id, toUserId: input.toUserId, content: input.content })
      .returning({ id: H.id });
    await tx.update(schema.tasks).set({ updatedAt: new Date() }).where(eq(schema.tasks.id, id));
    await logChange(tx, actor, {
      entityType: "task",
      entityId: id,
      projectId,
      action: "handoff_created",
      meta: { handoffId: row.id, round: Number(next), toUserId: input.toUserId, toName: recipient?.name },
    });
    await notify(tx, actor, {
      userIds: [input.toUserId],
      type: "handoff_received",
      entityType: "task",
      entityId: id,
      data: { taskKey: info.taskKey, title: info.title, round: Number(next) },
    });
  });
  return listHandoffs(actor, id);
}

export const respondHandoffInput = z.object({ status: z.enum(["accepted", "rejected"]) });

async function loadHandoff(actor: Actor, handoffId: number) {
  const [h] = await db.select().from(H).where(eq(H.id, handoffId));
  if (!h) throw notFound("Handover");
  const task = await taskIdFor(actor, h.taskId);
  return { h, task };
}

/** The recipient accepts (becoming the assignee) or declines a pending handover. */
export async function respondHandoff(actor: Actor, handoffId: number, input: z.infer<typeof respondHandoffInput>) {
  const { h, task } = await loadHandoff(actor, handoffId);
  await assertCanEditContent(actor, task.projectId);
  if (h.toUserId !== actor.user.id && !isAdmin(actor)) throw forbidden("Only the recipient can respond to this handover");
  const info = await taskInfo(h.taskId);
  await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(H).where(eq(H.id, h.id)).for("update");
    if (!locked) throw notFound("Handover");
    if (locked.status !== "pending") throw new ApiError("conflict", "This handover has already been answered");
    await tx.update(H).set({ status: input.status, respondedAt: new Date() }).where(eq(H.id, h.id));
    if (input.status === "accepted" && h.toUserId && info.assigneeId !== h.toUserId) {
      const people = await tx
        .select({ id: schema.users.id, name: schema.users.displayName })
        .from(schema.users)
        .where(sql`${schema.users.id} in (${h.toUserId}, ${info.assigneeId ?? 0})`);
      const label = (uid: number | null) => (uid ? { id: uid, label: people.find((p) => p.id === uid)?.name ?? `#${uid}` } : null);
      await tx.update(schema.tasks).set({ assigneeId: h.toUserId }).where(eq(schema.tasks.id, h.taskId));
      await logChange(tx, actor, {
        entityType: "task",
        entityId: h.taskId,
        projectId: task.projectId,
        action: "updated",
        changes: [{ field: "assignee", from: label(info.assigneeId), to: label(h.toUserId) }],
      });
    } else {
      await tx.update(schema.tasks).set({ updatedAt: new Date() }).where(eq(schema.tasks.id, h.taskId));
    }
    await logChange(tx, actor, {
      entityType: "task",
      entityId: h.taskId,
      projectId: task.projectId,
      action: input.status === "accepted" ? "handoff_accepted" : "handoff_rejected",
      meta: { handoffId: h.id, round: h.round },
    });
    await notify(tx, actor, {
      userIds: [h.fromUserId],
      type: input.status === "accepted" ? "handoff_accepted" : "handoff_rejected",
      entityType: "task",
      entityId: h.taskId,
      data: { taskKey: info.taskKey, title: info.title, round: h.round },
    });
  });
  return listHandoffs(actor, h.taskId);
}

export async function withdrawHandoff(actor: Actor, handoffId: number) {
  const { h, task } = await loadHandoff(actor, handoffId);
  await assertCanEditContent(actor, task.projectId);
  if (h.fromUserId !== actor.user.id && !isAdmin(actor)) throw forbidden("Only the sender can withdraw this handover");
  await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(H).where(eq(H.id, h.id)).for("update");
    if (!locked) throw notFound("Handover");
    if (locked.status !== "pending") throw new ApiError("conflict", "Only pending handovers can be withdrawn");
    await tx.delete(H).where(eq(H.id, h.id));
    await logChange(tx, actor, {
      entityType: "task",
      entityId: h.taskId,
      projectId: task.projectId,
      action: "handoff_withdrawn",
      meta: { handoffId: h.id, round: h.round },
    });
  });
}
