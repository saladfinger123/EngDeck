import "server-only";
import { and, asc, eq, gte, ilike, inArray, isNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { ApiError } from "../errors";
import { isoDate } from "./common";
import { labelsForTasks, listLabels } from "./labels";
import { listMilestones } from "./milestones";
import { assertCanView } from "./projects";
import { relationStats } from "./task-relations";
import { baseQuery, closureInput, taskIdFor, toDTO, updateTask } from "./tasks";
import { loggedHoursByTask } from "./work-logs";

const T = schema.tasks;
const CLOSED = ["done", "cancelled"] as const;

const csvInts = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0) : undefined));

export const projectViewQuery = z.object({
  q: z.string().trim().optional(),
  assignee: z.union([z.literal("none"), z.coerce.number().int()]).optional(),
  label: csvInts,
  milestone: z.union([z.literal("none"), z.coerce.number().int()]).optional(),
  type: csvInts,
  priority: csvInts,
  /** Hide tasks closed more than N days ago (board); default 30. */
  closedDays: z.coerce.number().int().min(0).max(3650).optional(),
});

export type ProjectViewQuery = z.infer<typeof projectViewQuery>;

/** Tasks of one project with labels, subtask progress, blockers and logged hours — shared by board, timeline and calendar. */
export async function projectTaskView(actor: Actor, projectId: number, query: ProjectViewQuery) {
  await assertCanView(actor, projectId);
  const where: SQL[] = [eq(T.projectId, projectId), isNull(T.deletedAt)];
  if (query.q) {
    const like = `%${query.q}%`;
    const n = query.q.match(/^(?:[A-Za-z][A-Za-z0-9]*-)?(\d+)$/);
    where.push(n ? or(eq(T.number, Number(n[1])), ilike(T.title, like))! : ilike(T.title, like));
  }
  if (query.assignee === "none") where.push(isNull(T.assigneeId));
  else if (typeof query.assignee === "number") where.push(eq(T.assigneeId, query.assignee));
  if (query.milestone === "none") where.push(isNull(T.milestoneId));
  else if (typeof query.milestone === "number") where.push(eq(T.milestoneId, query.milestone));
  if (query.type?.length) where.push(inArray(T.typeId, query.type));
  if (query.priority?.length) where.push(inArray(T.priorityId, query.priority));
  if (query.label?.length) {
    where.push(
      inArray(
        T.id,
        db.select({ id: schema.taskLabels.taskId }).from(schema.taskLabels).where(inArray(schema.taskLabels.labelId, query.label)),
      ),
    );
  }
  const closedDays = query.closedDays ?? 30;
  where.push(
    or(notInArray(schema.taskStatuses.category, [...CLOSED]), gte(T.updatedAt, sql`now() - make_interval(days => ${closedDays})`))!,
  );

  const rows = await baseQuery()
    .where(and(...where))
    .orderBy(asc(T.sortOrder), asc(T.number))
    .limit(1000);
  const tasks = rows.map((r) => toDTO(r));
  const ids = tasks.map((t) => t.id);
  const [labels, stats, hours, allLabels, milestones] = await Promise.all([
    labelsForTasks(ids),
    relationStats(ids),
    loggedHoursByTask(ids),
    listLabels(actor, projectId),
    listMilestones(actor, projectId),
  ]);
  return {
    tasks: tasks.map((t) => ({
      ...t,
      labels: labels.get(t.id) ?? [],
      subtasks: stats.subtasks.get(t.id) ?? null,
      openBlockers: stats.openBlockers.get(t.id) ?? 0,
      loggedHours: hours.get(t.id) ?? 0,
    })),
    dependencies: stats.edges,
    labels: allLabels,
    milestones,
    today: isoDate(),
  };
}

export type ProjectTaskView = Awaited<ReturnType<typeof projectTaskView>>;
export type ViewTask = ProjectTaskView["tasks"][number];

export const moveTaskInput = z.object({
  statusId: z.number().int().positive(),
  closure: closureInput.optional(),
  /** Full order of task ids in the destination column after the move. */
  orderedIds: z.array(z.number().int().positive()).max(1000).default([]),
});

/** Kanban drop: change status (logged like any edit) and persist the column order. */
export async function moveTask(actor: Actor, taskRef: string | number, input: z.infer<typeof moveTaskInput>) {
  const { id, projectId } = await taskIdFor(actor, taskRef, { edit: true });
  const [project] = await db.select({ status: schema.projects.status }).from(schema.projects).where(eq(schema.projects.id, projectId));
  if (project?.status === "archived") throw new ApiError("conflict", "Archived projects are read-only");
  const task = await updateTask(actor, id, { statusId: input.statusId, closure: input.closure });
  const ordered = input.orderedIds.includes(id) ? input.orderedIds : [...input.orderedIds, id];
  if (ordered.length) {
    const cases = sql.join(
      ordered.map((tid, i) => sql`when ${tid} then ${i + 1}`),
      sql` `,
    );
    await db
      .update(T)
      .set({ sortOrder: sql`case ${T.id} ${cases} else ${T.sortOrder} end`, updatedAt: sql`${T.updatedAt}` })
      .where(and(eq(T.projectId, projectId), inArray(T.id, ordered)));
  }
  return task;
}

/** Open / overdue task counts and hours logged in the last 30 days per member. */
export async function memberWorkload(actor: Actor, projectId: number) {
  await assertCanView(actor, projectId);
  const today = isoDate();
  const [tasks, hours] = await Promise.all([
    db
      .select({
        userId: T.assigneeId,
        open: sql<number>`count(*) filter (where ${schema.taskStatuses.category} not in ('done','cancelled'))`,
        overdue: sql<number>`count(*) filter (where ${schema.taskStatuses.category} not in ('done','cancelled') and ${T.dueDate} < ${today})`,
        done: sql<number>`count(*) filter (where ${schema.taskStatuses.category} = 'done')`,
      })
      .from(T)
      .innerJoin(schema.taskStatuses, eq(schema.taskStatuses.id, T.statusId))
      .where(and(eq(T.projectId, projectId), isNull(T.deletedAt)))
      .groupBy(T.assigneeId),
    db
      .select({ userId: schema.workLogs.userId, hours: sql<string>`sum(${schema.workLogs.hours})` })
      .from(schema.workLogs)
      .where(and(eq(schema.workLogs.projectId, projectId), gte(schema.workLogs.workDate, isoDate(-30))))
      .groupBy(schema.workLogs.userId),
  ]);
  const out = new Map<number, { open: number; overdue: number; done: number; hours30d: number }>();
  for (const r of tasks) {
    if (r.userId == null) continue;
    out.set(r.userId, { open: Number(r.open), overdue: Number(r.overdue), done: Number(r.done), hours30d: 0 });
  }
  for (const r of hours) {
    const cur = out.get(r.userId) ?? { open: 0, overdue: 0, done: 0, hours30d: 0 };
    cur.hours30d = Math.round(Number(r.hours) * 100) / 100;
    out.set(r.userId, cur);
  }
  return Object.fromEntries(out);
}

export type MemberWorkload = Awaited<ReturnType<typeof memberWorkload>>;
