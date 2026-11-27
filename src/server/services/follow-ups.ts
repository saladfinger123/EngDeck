import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { ApiError } from "../errors";
import { logChange, userSummaryColumns } from "./common";
import { notifyTaskFollowUp } from "./notifications";
import { taskIdFor } from "./tasks";

const F = schema.taskFollowUps;

export const followUpInput = z.object({
  summary: z.string().trim().min(1).max(500),
  detail: z.string().trim().min(1).max(20_000),
  nextAction: z.string().trim().max(500).nullish(),
  waitingOn: z.string().trim().max(200).nullish(),
  nextFollowUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
});

export async function listTaskFollowUps(actor: Actor, taskRef: string | number) {
  const { id } = await taskIdFor(actor, taskRef);
  const rows = await db.select({ record: F, author: userSummaryColumns })
    .from(F)
    .leftJoin(schema.users, eq(schema.users.id, F.authorId))
    .where(eq(F.taskId, id))
    .orderBy(desc(F.createdAt), desc(F.id));
  return rows.map(({ record, author }) => ({
    id: record.id,
    taskId: record.taskId,
    summary: record.summary,
    detail: record.detail,
    createdAt: record.createdAt,
    author,
    viaAgent: record.viaAgent,
  }));
}

export type TaskFollowUpDTO = Awaited<ReturnType<typeof listTaskFollowUps>>[number];

export async function addTaskFollowUp(actor: Actor, taskRef: string | number, input: z.infer<typeof followUpInput>) {
  const { id, projectId } = await taskIdFor(actor, taskRef, { edit: true });
  const [project] = await db.select({ status: schema.projects.status }).from(schema.projects).where(eq(schema.projects.id, projectId));
  if (project?.status === "archived") throw new ApiError("conflict", "Archived projects are read-only");
  const row = await db.transaction(async (tx) => {
    // Serialize records for this task so the cached list summary always names the newest record.
    const locked = await tx.execute(sql`select id from tasks where id = ${id} and deleted_at is null for update`);
    if (!locked.length) throw new ApiError("conflict", "Task is no longer available");
    const [record] = await tx.insert(F).values({
      taskId: id,
      authorId: actor.user.id,
      summary: input.summary,
      detail: input.detail,
      viaAgent: actor.viaApiKey,
    }).returning();
    await tx.update(schema.tasks).set({
      latestProgressSummary: record.summary,
      latestProgressAt: record.createdAt,
      ...(input.nextAction !== undefined ? { nextAction: input.nextAction } : {}),
      ...(input.waitingOn !== undefined ? { waitingOn: input.waitingOn } : {}),
      ...(input.nextFollowUpDate !== undefined ? { nextFollowUpDate: input.nextFollowUpDate } : {}),
      updatedAt: new Date(),
    }).where(and(eq(schema.tasks.id, id), isNull(schema.tasks.deletedAt)));
    await logChange(tx, actor, {
      entityType: "task", entityId: id, projectId,
      action: "follow_up_added", meta: { followUpId: record.id, summary: record.summary },
    });
    await notifyTaskFollowUp(tx, actor, id, record.summary);
    return record;
  });
  return (await listTaskFollowUps(actor, id)).find((item) => item.id === row.id)!;
}
