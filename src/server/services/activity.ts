import "server-only";
import { and, desc, eq, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { userSummaryColumns } from "./common";
import { assertCanView, visibleProjectIds } from "./projects";
import { taskIdFor } from "./tasks";

const L = schema.changeLogs;

async function query(where: SQL[], limit: number) {
  const rows = await db
    .select({
      log: L,
      actor: userSummaryColumns,
      project: { id: schema.projects.id, key: schema.projects.key, name: schema.projects.name, color: schema.projects.color },
      task: { id: schema.tasks.id, number: schema.tasks.number, title: schema.tasks.title },
      doc: { id: schema.docs.id, title: schema.docs.title, deletedAt: schema.docs.deletedAt },
    })
    .from(L)
    .leftJoin(schema.users, eq(schema.users.id, L.actorId))
    .leftJoin(schema.projects, eq(schema.projects.id, L.projectId))
    .leftJoin(schema.tasks, and(eq(L.entityType, "task"), eq(schema.tasks.id, L.entityId)))
    .leftJoin(schema.docs, and(eq(L.entityType, "doc"), eq(schema.docs.id, L.entityId)))
    .where(and(...where))
    .orderBy(desc(L.createdAt), desc(L.id))
    .limit(limit);
  return rows.map((r) => ({
    id: r.log.id,
    entityType: r.log.entityType,
    entityId: r.log.entityId,
    action: r.log.action,
    changes: r.log.changes,
    meta: r.log.meta,
    viaAgent: r.log.viaAgent,
    createdAt: r.log.createdAt,
    actor: r.actor,
    project: r.project,
    task: r.task && r.project ? { id: r.task.id, key: `${r.project.key}-${r.task.number}`, title: r.task.title } : null,
    doc: r.doc ? { id: r.doc.id, title: r.doc.title, deleted: !!r.doc.deletedAt } : null,
  }));
}

export type ActivityDTO = Awaited<ReturnType<typeof query>>[number];

export async function taskActivity(actor: Actor, taskRef: string | number, limit = 100) {
  const { id } = await taskIdFor(actor, taskRef);
  return query([eq(L.entityType, "task"), eq(L.entityId, id)], limit);
}

export async function projectActivity(actor: Actor, projectId: number, opts: { limit?: number; before?: number } = {}) {
  await assertCanView(actor, projectId);
  const where = [eq(L.projectId, projectId)];
  if (opts.before) where.push(lt(L.id, opts.before));
  return query(where, opts.limit ?? 50);
}

/** Recent activity across all projects the actor can see. */
export async function recentActivity(actor: Actor, limit = 15) {
  const ids = await visibleProjectIds(actor);
  const where: SQL[] = [sql`${L.projectId} is not null`, sql`${L.action} <> 'deleted'`];
  if (ids) {
    if (!ids.length) return [];
    where.push(inArray(L.projectId, ids));
  }
  return query(where, limit);
}

export const feedQuery = z.object({
  project: z.coerce.number().int().positive().optional(),
  kind: z.enum(["all", "task", "doc", "project"]).default("all"),
  mine: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

/** 动态: project activity plus org/department knowledge-base edits, newest first. */
export async function activityFeed(actor: Actor, q: z.infer<typeof feedQuery>) {
  const ids = await visibleProjectIds(actor);
  const kbOutsideProjects = and(isNull(L.projectId), eq(L.entityType, "doc"))!;
  const where: SQL[] = [
    ids ? (ids.length ? or(inArray(L.projectId, ids), kbOutsideProjects)! : kbOutsideProjects) : or(sql`${L.projectId} is not null`, kbOutsideProjects)!,
  ];
  if (q.project) {
    if (ids && !ids.includes(q.project)) return [];
    where.push(eq(L.projectId, q.project));
  }
  if (q.kind !== "all") where.push(eq(L.entityType, q.kind));
  if (q.mine) where.push(eq(L.actorId, actor.user.id));
  if (q.before) where.push(lt(L.id, q.before));
  return query(where, q.limit);
}
