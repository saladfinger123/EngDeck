import "server-only";
import { and, desc, eq, gte, inArray, isNull, lte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";
import { isoDate, logChange, userSummaryColumns } from "./common";
import { assertCanEditContent, assertCanView, memberRole } from "./projects";
import { taskIdFor } from "./tasks";

const W = schema.workLogs;
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

export const workLogInput = z.object({
  hours: z.number().positive().max(24),
  workDate: dateStr,
  note: z.string().trim().max(2000).nullish(),
  taskId: z.number().int().positive().nullish(),
  userId: z.number().int().positive().optional(),
});
export const updateWorkLogInput = workLogInput.omit({ taskId: true, userId: true }).partial();

export const projectWorkLogsQuery = z.object({
  from: dateStr.optional(),
  to: dateStr.optional(),
  user: z.coerce.number().int().positive().optional(),
});

const select = {
  log: W,
  user: userSummaryColumns,
  task: { id: schema.tasks.id, number: schema.tasks.number, title: schema.tasks.title },
  projectKey: schema.projects.key,
};

function rows(where: SQL[]) {
  return db
    .select(select)
    .from(W)
    .innerJoin(schema.users, eq(schema.users.id, W.userId))
    .innerJoin(schema.projects, eq(schema.projects.id, W.projectId))
    .leftJoin(schema.tasks, eq(schema.tasks.id, W.taskId))
    .where(and(...where))
    .orderBy(desc(W.workDate), desc(W.id));
}

function toDTO(r: Awaited<ReturnType<typeof rows>>[number]) {
  return {
    id: r.log.id,
    hours: Number(r.log.hours),
    workDate: r.log.workDate,
    note: r.log.note,
    createdAt: r.log.createdAt,
    user: r.user,
    task: r.task ? { id: r.task.id, key: `${r.projectKey}-${r.task.number}`, title: r.task.title } : null,
  };
}

export type WorkLogDTO = ReturnType<typeof toDTO>;

const canManage = async (actor: Actor, projectId: number) => {
  if (isAdmin(actor)) return true;
  const role = await memberRole(projectId, actor.user.id);
  return role === "owner" || role === "admin";
};

export async function listTaskWorkLogs(actor: Actor, taskRef: string | number) {
  const { id } = await taskIdFor(actor, taskRef);
  const items = (await rows([eq(W.taskId, id)])).map(toDTO);
  return { items, totalHours: round(items.reduce((s, i) => s + i.hours, 0)) };
}

const round = (n: number) => Math.round(n * 100) / 100;

async function insert(actor: Actor, projectId: number, input: z.infer<typeof workLogInput>) {
  if (input.workDate > isoDate(1)) throw new ApiError("validation_failed", "Work date cannot be in the future", [{ path: "workDate" }]);
  let userId = actor.user.id;
  if (input.userId && input.userId !== actor.user.id) {
    if (!(await canManage(actor, projectId))) throw forbidden("Only project admins can log time for others");
    if (!(await memberRole(projectId, input.userId))) throw new ApiError("bad_request", "User is not a project member");
    userId = input.userId;
  }
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(W)
      .values({ projectId, taskId: input.taskId ?? null, userId, hours: String(input.hours), workDate: input.workDate, note: input.note ?? null })
      .returning({ id: W.id });
    await logChange(tx, actor, {
      entityType: input.taskId ? "task" : "project",
      entityId: input.taskId ?? projectId,
      projectId,
      action: "work_logged",
      meta: { workLogId: row.id, hours: input.hours, workDate: input.workDate },
    });
    return row.id;
  });
  return getWorkLog(id);
}

async function getWorkLog(id: number) {
  const [row] = await rows([eq(W.id, id)]);
  if (!row) throw notFound("Work log");
  return toDTO(row);
}

export async function createTaskWorkLog(actor: Actor, taskRef: string | number, input: z.infer<typeof workLogInput>) {
  const { id, projectId } = await taskIdFor(actor, taskRef, { edit: true });
  return insert(actor, projectId, { ...input, taskId: id });
}

export async function createProjectWorkLog(actor: Actor, projectId: number, input: z.infer<typeof workLogInput>) {
  await assertCanEditContent(actor, projectId);
  if (input.taskId) {
    const t = await taskIdFor(actor, input.taskId);
    if (t.projectId !== projectId) throw new ApiError("bad_request", "Task belongs to another project");
  }
  return insert(actor, projectId, input);
}

async function loadEditable(actor: Actor, id: number) {
  const [row] = await db.select().from(W).where(eq(W.id, id));
  if (!row) throw notFound("Work log");
  await assertCanEditContent(actor, row.projectId);
  if (row.userId !== actor.user.id && !(await canManage(actor, row.projectId))) throw forbidden("You can only change your own time entries");
  return row;
}

export async function updateWorkLog(actor: Actor, id: number, input: z.infer<typeof updateWorkLogInput>) {
  await loadEditable(actor, id);
  if (input.workDate && input.workDate > isoDate(1)) throw new ApiError("validation_failed", "Work date cannot be in the future", [{ path: "workDate" }]);
  await db
    .update(W)
    .set({ ...input, hours: input.hours == null ? undefined : String(input.hours) })
    .where(eq(W.id, id));
  return getWorkLog(id);
}

export async function deleteWorkLog(actor: Actor, id: number) {
  const row = await loadEditable(actor, id);
  await db.transaction(async (tx) => {
    await tx.delete(W).where(eq(W.id, id));
    await logChange(tx, actor, {
      entityType: row.taskId ? "task" : "project",
      entityId: row.taskId ?? row.projectId,
      projectId: row.projectId,
      action: "work_log_deleted",
      meta: { hours: Number(row.hours), workDate: row.workDate },
    });
  });
}

/** Entries plus per-member, per-task and per-day totals for the project hours tab. */
export async function projectWorkLogs(actor: Actor, projectId: number, query: z.infer<typeof projectWorkLogsQuery>) {
  await assertCanView(actor, projectId);
  const where: SQL[] = [eq(W.projectId, projectId)];
  if (query.from) where.push(gte(W.workDate, query.from));
  if (query.to) where.push(lte(W.workDate, query.to));
  if (query.user) where.push(eq(W.userId, query.user));
  const items = (await rows(where).limit(1000)).map(toDTO);

  const byUser = new Map<number, { user: WorkLogDTO["user"]; hours: number; entries: number }>();
  const byTask = new Map<string, { task: WorkLogDTO["task"]; hours: number }>();
  const byDay = new Map<string, number>();
  for (const i of items) {
    const u = byUser.get(i.user.id) ?? { user: i.user, hours: 0, entries: 0 };
    u.hours += i.hours;
    u.entries += 1;
    byUser.set(i.user.id, u);
    const key = i.task ? String(i.task.id) : "none";
    const tk = byTask.get(key) ?? { task: i.task, hours: 0 };
    tk.hours += i.hours;
    byTask.set(key, tk);
    byDay.set(i.workDate, (byDay.get(i.workDate) ?? 0) + i.hours);
  }

  const [est] = await db
    .select({
      estimate: sql<string | null>`sum(${schema.tasks.estimateHours})`,
      logged: sql<string | null>`(select sum(${W.hours}) from ${W} where ${W.projectId} = ${projectId})`,
    })
    .from(schema.tasks)
    .where(and(eq(schema.tasks.projectId, projectId), isNull(schema.tasks.deletedAt)));

  return {
    items,
    summary: {
      totalHours: round(items.reduce((s, i) => s + i.hours, 0)),
      allTimeHours: round(Number(est?.logged ?? 0)),
      estimateHours: round(Number(est?.estimate ?? 0)),
      byUser: [...byUser.values()].map((u) => ({ ...u, hours: round(u.hours) })).sort((a, b) => b.hours - a.hours),
      byTask: [...byTask.values()].map((v) => ({ ...v, hours: round(v.hours) })).sort((a, b) => b.hours - a.hours),
      byDay: [...byDay.entries()].map(([date, hours]) => ({ date, hours: round(hours) })).sort((a, b) => a.date.localeCompare(b.date)),
    },
  };
}

export type ProjectWorkLogs = Awaited<ReturnType<typeof projectWorkLogs>>;

/** Logged hours per task, for cards and the task sidebar. */
export async function loggedHoursByTask(taskIds: number[]) {
  if (!taskIds.length) return new Map<number, number>();
  const res = await db
    .select({ taskId: W.taskId, hours: sql<string>`sum(${W.hours})` })
    .from(W)
    .where(inArray(W.taskId, taskIds))
    .groupBy(W.taskId);
  return new Map(res.map((r) => [r.taskId!, Number(r.hours)]));
}
