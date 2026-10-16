import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { ApiError, notFound } from "../errors";
import { isoDate, logChange } from "./common";
import { assertCanEditContent, assertCanView } from "./projects";

const M = schema.milestones;
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD").nullish();

export const milestoneInput = z
  .object({
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().max(5000).nullish(),
    startDate: dateStr,
    dueDate: dateStr,
    status: z.enum(["open", "closed"]).optional(),
    sortOrder: z.number().int().optional(),
  })
  .refine((v) => !v.startDate || !v.dueDate || v.startDate <= v.dueDate, {
    message: "Start date must be on or before due date",
    path: ["dueDate"],
  });
export const updateMilestoneInput = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).nullish(),
  startDate: dateStr,
  dueDate: dateStr,
  status: z.enum(["open", "closed"]).optional(),
  sortOrder: z.number().int().optional(),
});

export async function listMilestones(actor: Actor, projectId: number) {
  await assertCanView(actor, projectId);
  const rows = await db
    .select({
      m: M,
      total: sql<number>`count(${schema.tasks.id})`,
      done: sql<number>`count(${schema.tasks.id}) filter (where ${schema.taskStatuses.category} in ('done','cancelled'))`,
    })
    .from(M)
    .leftJoin(schema.tasks, and(eq(schema.tasks.milestoneId, M.id), isNull(schema.tasks.deletedAt)))
    .leftJoin(schema.taskStatuses, eq(schema.taskStatuses.id, schema.tasks.statusId))
    .where(eq(M.projectId, projectId))
    .groupBy(M.id)
    .orderBy(asc(M.status), sql`${M.dueDate} asc nulls last`, asc(M.sortOrder), asc(M.id));
  const today = isoDate();
  return rows.map((r) => ({
    ...r.m,
    total: Number(r.total),
    done: Number(r.done),
    isOverdue: r.m.status === "open" && !!r.m.dueDate && r.m.dueDate < today,
  }));
}

export type MilestoneDTO = Awaited<ReturnType<typeof listMilestones>>[number];

async function load(id: number) {
  const [row] = await db.select().from(M).where(eq(M.id, id));
  if (!row) throw notFound("Milestone");
  return row;
}

export async function getMilestone(actor: Actor, id: number) {
  const row = await load(id);
  return (await listMilestones(actor, row.projectId)).find((m) => m.id === id)!;
}

export async function createMilestone(actor: Actor, projectId: number, input: z.infer<typeof milestoneInput>) {
  await assertCanEditContent(actor, projectId);
  const id = await db.transaction(async (tx) => {
    const [row] = await tx.insert(M).values({ ...input, projectId }).returning({ id: M.id });
    await logChange(tx, actor, { entityType: "milestone", entityId: row.id, projectId, action: "milestone_created", meta: { name: input.name } });
    return row.id;
  });
  return getMilestone(actor, id);
}

export async function updateMilestone(actor: Actor, id: number, input: z.infer<typeof updateMilestoneInput>) {
  const before = await load(id);
  await assertCanEditContent(actor, before.projectId);
  const start = input.startDate !== undefined ? input.startDate : before.startDate;
  const due = input.dueDate !== undefined ? input.dueDate : before.dueDate;
  if (start && due && start > due) throw new ApiError("validation_failed", "Start date must be on or before due date", [{ path: "dueDate" }]);
  const changes = Object.entries(input)
    .filter(([k, v]) => v !== undefined && k !== "sortOrder" && (before as Record<string, unknown>)[k] !== v)
    .map(([field, to]) => ({ field, from: (before as Record<string, unknown>)[field] ?? null, to }));
  await db.transaction(async (tx) => {
    await tx.update(M).set(input).where(eq(M.id, id));
    if (changes.length) {
      await logChange(tx, actor, {
        entityType: "milestone",
        entityId: id,
        projectId: before.projectId,
        action: input.status && input.status !== before.status ? (input.status === "closed" ? "milestone_closed" : "milestone_reopened") : "milestone_updated",
        changes,
        meta: { name: input.name ?? before.name },
      });
    }
  });
  return getMilestone(actor, id);
}

export async function deleteMilestone(actor: Actor, id: number) {
  const before = await load(id);
  await assertCanEditContent(actor, before.projectId);
  await db.transaction(async (tx) => {
    await tx.delete(M).where(eq(M.id, id));
    await logChange(tx, actor, { entityType: "milestone", entityId: id, projectId: before.projectId, action: "milestone_deleted", meta: { name: before.name } });
  });
}
