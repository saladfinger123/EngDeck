import "server-only";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { ApiError, conflict, notFound } from "../errors";
import { isoDate, logChange } from "./common";
import { visibleProjectIds } from "./projects";
import { baseQuery, subtaskStatsMap, taskIdFor, toDTO, type SubtaskStats } from "./tasks";

const T = schema.tasks;
const D = schema.taskDependencies;

export const dependencyInput = z.object({
  task: z.union([z.string().trim().min(1), z.number().int().positive()]),
  relation: z.enum(["blocked_by", "blocks", "relates"]),
});

async function tasksByIds(actor: Actor, ids: number[]) {
  if (!ids.length) return [];
  const visible = await visibleProjectIds(actor);
  const rows = await baseQuery()
    .where(and(inArray(T.id, ids), isNull(T.deletedAt), visible ? inArray(T.projectId, visible.length ? visible : [0]) : undefined))
    .orderBy(asc(T.sortOrder), asc(T.number));
  return rows.map((r) => toDTO(r));
}

export async function listSubtasks(actor: Actor, taskRef: string | number) {
  const { id } = await taskIdFor(actor, taskRef);
  const rows = await baseQuery()
    .where(and(eq(T.parentId, id), isNull(T.deletedAt)))
    .orderBy(asc(T.sortOrder), asc(T.number));
  const stats = await subtaskStatsMap(rows.map((r) => r.task.id));
  return rows.map((r) => toDTO(r, stats.get(r.task.id) ?? null));
}

export async function listDependencies(actor: Actor, taskRef: string | number) {
  const { id } = await taskIdFor(actor, taskRef);
  const rows = await db.select().from(D).where(or(eq(D.taskId, id), eq(D.dependsOnId, id)));
  const otherIds = rows.map((r) => (r.taskId === id ? r.dependsOnId : r.taskId));
  const tasks = new Map((await tasksByIds(actor, otherIds)).map((t) => [t.id, t]));
  const pick = (ids: number[]) => ids.map((x) => tasks.get(x)).filter((t): t is NonNullable<typeof t> => !!t);
  return {
    blockedBy: pick(rows.filter((r) => r.type === "blocks" && r.taskId === id).map((r) => r.dependsOnId)),
    blocks: pick(rows.filter((r) => r.type === "blocks" && r.dependsOnId === id).map((r) => r.taskId)),
    related: pick(rows.filter((r) => r.type === "relates").map((r) => (r.taskId === id ? r.dependsOnId : r.taskId))),
  };
}

export type DependenciesDTO = Awaited<ReturnType<typeof listDependencies>>;

/** True if `from` already (transitively) waits on `to` through "blocks" edges. */
async function reaches(from: number, to: number) {
  const rows = await db.execute<{ id: number }>(sql`
    with recursive chain(id) as (
      select depends_on_id from task_dependencies where task_id = ${from} and type = 'blocks'
      union select d.depends_on_id from task_dependencies d join chain c on d.task_id = c.id where d.type = 'blocks'
    ) select id from chain where id = ${to} limit 1`);
  return rows.length > 0;
}

async function assertProjectNotArchived(projectId: number) {
  const [p] = await db.select({ status: schema.projects.status }).from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!p) throw notFound("Project");
  if (p.status === "archived") throw conflict("Archived projects are read-only");
}

export async function addDependency(actor: Actor, taskRef: string | number, input: z.infer<typeof dependencyInput>) {
  const me = await taskIdFor(actor, taskRef, { edit: true });
  const other = await taskIdFor(actor, input.task);
  if (other.projectId !== me.projectId) await assertProjectNotArchived(other.projectId);
  if (me.id === other.id) throw new ApiError("bad_request", "A task cannot depend on itself");
  const [existing] = await db
    .select()
    .from(D)
    .where(or(and(eq(D.taskId, me.id), eq(D.dependsOnId, other.id)), and(eq(D.taskId, other.id), eq(D.dependsOnId, me.id))));
  if (existing) throw conflict("These tasks are already linked");
  const [waiter, blocker] = input.relation === "blocks" ? [other.id, me.id] : [me.id, other.id];
  if (input.relation !== "relates" && (await reaches(blocker, waiter))) {
    throw new ApiError("bad_request", "That dependency would create a cycle");
  }
  const [o] = await db
    .select({ number: T.number, key: schema.projects.key })
    .from(T)
    .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .where(eq(T.id, other.id));
  await db.transaction(async (tx) => {
    await tx.insert(D).values({ taskId: waiter, dependsOnId: blocker, type: input.relation === "relates" ? "relates" : "blocks" });
    await logChange(tx, actor, {
      entityType: "task",
      entityId: me.id,
      projectId: me.projectId,
      action: "dependency_added",
      meta: { relation: input.relation, taskId: other.id, key: `${o.key}-${o.number}` },
    });
  });
  return listDependencies(actor, me.id);
}

export async function removeDependency(actor: Actor, taskRef: string | number, otherRef: string | number) {
  const me = await taskIdFor(actor, taskRef, { edit: true });
  const other = await taskIdFor(actor, otherRef);
  if (other.projectId !== me.projectId) await assertProjectNotArchived(other.projectId);
  const removed = await db
    .delete(D)
    .where(or(and(eq(D.taskId, me.id), eq(D.dependsOnId, other.id)), and(eq(D.taskId, other.id), eq(D.dependsOnId, me.id))))
    .returning();
  if (removed.length) {
    await logChange(db, actor, { entityType: "task", entityId: me.id, projectId: me.projectId, action: "dependency_removed", meta: { taskId: other.id } });
  }
  return listDependencies(actor, me.id);
}

/** Per task: subtask progress and number of unfinished blockers. Used by board, timeline and calendar. */
export async function relationStats(taskIds: number[]) {
  const subtasks = new Map<number, SubtaskStats>();
  const openBlockers = new Map<number, number>();
  const edges: { taskId: number; dependsOnId: number }[] = [];
  if (!taskIds.length) return { subtasks, openBlockers, edges };
  const today = isoDate();
  const [sub, blk, all] = await Promise.all([
    db
      .select({
        parentId: T.parentId,
        total: sql<number>`count(*)`,
        done: sql<number>`count(*) filter (where ${schema.taskStatuses.category} in ('done','cancelled'))`,
        overdue: sql<number>`count(*) filter (where ${schema.taskStatuses.category} not in ('done','cancelled') and ${T.dueDate} < ${today})`,
      })
      .from(T)
      .innerJoin(schema.taskStatuses, eq(schema.taskStatuses.id, T.statusId))
      .where(and(inArray(T.parentId, taskIds), isNull(T.deletedAt)))
      .groupBy(T.parentId),
    db
      .select({ taskId: D.taskId, n: sql<number>`count(*)` })
      .from(D)
      .innerJoin(T, eq(T.id, D.dependsOnId))
      .innerJoin(schema.taskStatuses, eq(schema.taskStatuses.id, T.statusId))
      .where(
        and(
          inArray(D.taskId, taskIds),
          eq(D.type, "blocks"),
          isNull(T.deletedAt),
          sql`${schema.taskStatuses.category} not in ('done','cancelled')`,
        ),
      )
      .groupBy(D.taskId),
    db
      .select({ taskId: D.taskId, dependsOnId: D.dependsOnId })
      .from(D)
      .where(and(eq(D.type, "blocks"), inArray(D.taskId, taskIds), inArray(D.dependsOnId, taskIds))),
  ]);
  sub.forEach((r) => subtasks.set(r.parentId!, { total: Number(r.total), done: Number(r.done), overdue: Number(r.overdue) }));
  blk.forEach((r) => openBlockers.set(r.taskId, Number(r.n)));
  return { subtasks, openBlockers, edges: all };
}
