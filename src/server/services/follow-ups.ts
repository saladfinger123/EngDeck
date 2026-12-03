import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema, type Tx } from "@/db";
import type { SourceRef } from "@/db/schema";
import type { Actor } from "../auth";
import { ApiError } from "../errors";
import { logChange, userSummaryColumns, type UserSummary } from "./common";
import { notifyTaskFollowUp } from "./notifications";
import { sourceRefInput, taskIdFor } from "./tasks";

const F = schema.taskFollowUps;

export const followUpInput = z.object({
  summary: z.string().trim().min(1).max(500),
  detail: z.string().trim().min(1).max(20_000),
  nextAction: z.string().trim().max(500).nullish(),
  waitingOn: z.string().trim().max(200).nullish(),
  nextFollowUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  idempotencyKey: z.string().trim().min(1).max(128).nullish(),
  sourceRef: sourceRefInput.nullish(),
});

export const batchFollowUpItemInput = followUpInput.extend({
  task: z.union([z.string().trim().min(1).max(40), z.number().int().positive()]),
});

export const batchFollowUpsInput = z.object({
  items: z.array(batchFollowUpItemInput).min(1).max(50),
});

function toFollowUpDTO(record: typeof F.$inferSelect, author: UserSummary | null) {
  return {
    id: record.id,
    taskId: record.taskId,
    summary: record.summary,
    detail: record.detail,
    sourceRef: (record.sourceRef as SourceRef | null) ?? null,
    createdAt: record.createdAt,
    author,
    viaAgent: record.viaAgent,
  };
}

export async function listTaskFollowUps(actor: Actor, taskRef: string | number) {
  const { id } = await taskIdFor(actor, taskRef);
  const rows = await db
    .select({ record: F, author: userSummaryColumns })
    .from(F)
    .leftJoin(schema.users, eq(schema.users.id, F.authorId))
    .where(eq(F.taskId, id))
    .orderBy(desc(F.createdAt), desc(F.id));
  return rows.map(({ record, author }) => toFollowUpDTO(record, author));
}

export type TaskFollowUpDTO = Awaited<ReturnType<typeof listTaskFollowUps>>[number];

function isUniqueViolation(err: unknown): boolean {
  let cur: unknown = err;
  for (let i = 0; i < 5 && cur && typeof cur === "object"; i++) {
    if ((cur as { code?: unknown }).code === "23505") return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}

async function insertFollowUpInTx(
  tx: Tx,
  actor: Actor,
  taskMeta: { id: number; projectId: number },
  input: z.infer<typeof followUpInput>,
): Promise<{ dto: TaskFollowUpDTO; deduplicated: boolean }> {
  const idempotencyKey = input.idempotencyKey?.trim() || null;
  if (idempotencyKey) {
    const [existing] = await tx
      .select({ record: F, author: userSummaryColumns })
      .from(F)
      .leftJoin(schema.users, eq(schema.users.id, F.authorId))
      .where(and(eq(F.taskId, taskMeta.id), eq(F.idempotencyKey, idempotencyKey)))
      .limit(1);
    if (existing) {
      return { dto: toFollowUpDTO(existing.record, existing.author), deduplicated: true };
    }
  }

  const [record] = await tx
    .insert(F)
    .values({
      taskId: taskMeta.id,
      authorId: actor.user.id,
      summary: input.summary,
      detail: input.detail,
      idempotencyKey,
      sourceRef: input.sourceRef ?? null,
      viaAgent: actor.viaApiKey,
    })
    .returning();

  await tx
    .update(schema.tasks)
    .set({
      latestProgressSummary: record.summary,
      latestProgressAt: record.createdAt,
      ...(input.nextAction !== undefined ? { nextAction: input.nextAction } : {}),
      ...(input.waitingOn !== undefined ? { waitingOn: input.waitingOn } : {}),
      ...(input.nextFollowUpDate !== undefined ? { nextFollowUpDate: input.nextFollowUpDate } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(schema.tasks.id, taskMeta.id), isNull(schema.tasks.deletedAt)));

  await logChange(tx, actor, {
    entityType: "task",
    entityId: taskMeta.id,
    projectId: taskMeta.projectId,
    action: "follow_up_added",
    meta: { followUpId: record.id, summary: record.summary },
  });
  await notifyTaskFollowUp(tx, actor, taskMeta.id, record.summary);

  const author: UserSummary = {
    id: actor.user.id,
    username: actor.user.username,
    displayName: actor.user.displayName,
    avatarColor: actor.user.avatarColor,
  };
  return { dto: toFollowUpDTO(record, author), deduplicated: false };
}

export async function addTaskFollowUp(
  actor: Actor,
  taskRef: string | number,
  input: z.infer<typeof followUpInput>,
): Promise<TaskFollowUpDTO & { deduplicated?: boolean }> {
  const taskMeta = await taskIdFor(actor, taskRef, { edit: true });
  const idempotencyKey = input.idempotencyKey?.trim() || null;

  try {
    const res = await db.transaction(async (tx) => {
      // Serialize records for this task so the cached list summary always names the newest record.
      const locked = await tx.execute(sql`select id from tasks where id = ${taskMeta.id} and deleted_at is null for update`);
      if (!locked.length) throw new ApiError("conflict", "Task is no longer available");
      return insertFollowUpInTx(tx, actor, taskMeta, input);
    });
    return res.deduplicated ? { ...res.dto, deduplicated: true } : res.dto;
  } catch (err) {
    if (idempotencyKey && isUniqueViolation(err)) {
      const [existing] = await db
        .select({ record: F, author: userSummaryColumns })
        .from(F)
        .leftJoin(schema.users, eq(schema.users.id, F.authorId))
        .where(and(eq(F.taskId, taskMeta.id), eq(F.idempotencyKey, idempotencyKey)))
        .limit(1);
      if (existing) return { ...toFollowUpDTO(existing.record, existing.author), deduplicated: true };
    }
    throw err;
  }
}

export async function batchAddFollowUps(
  actor: Actor,
  input: z.infer<typeof batchFollowUpsInput>,
): Promise<{
  created: number;
  deduplicated: number;
  items: Array<TaskFollowUpDTO & { deduplicated: boolean }>;
}> {
  const resolved = await Promise.all(
    input.items.map(async (item) => ({
      taskMeta: await taskIdFor(actor, item.task, { edit: true }),
      input: item,
    })),
  );

  const uniqueTaskIds = [...new Set(resolved.map((r) => r.taskMeta.id))].sort((a, b) => a - b);

  return db.transaction(async (tx) => {
    const locked = await tx
      .select({ id: schema.tasks.id })
      .from(schema.tasks)
      .where(and(inArray(schema.tasks.id, uniqueTaskIds), isNull(schema.tasks.deletedAt)))
      .orderBy(schema.tasks.id)
      .for("update");
    if (locked.length !== uniqueTaskIds.length) {
      throw new ApiError("conflict", "One or more tasks are no longer available");
    }

    let created = 0;
    let deduplicated = 0;
    const items: Array<TaskFollowUpDTO & { deduplicated: boolean }> = [];
    for (const entry of resolved) {
      const res = await insertFollowUpInTx(tx, actor, entry.taskMeta, entry.input);
      if (res.deduplicated) deduplicated++;
      else created++;
      items.push({ ...res.dto, deduplicated: res.deduplicated });
    }
    return { created, deduplicated, items };
  });
}
