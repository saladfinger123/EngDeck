import "server-only";
import { cache } from "react";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { ProjectWorkflowRules } from "@/db/schema";
import { intersectAllowedProjects, isProjectAllowedByScope, isProjectScopedKey } from "../api-key-scope";
import { isAdmin, type Actor } from "../auth";
import { ApiError, conflict, forbidden, notFound } from "../errors";
import { isProjectIconKey } from "@/lib/project-appearance";
import { escapeLike, logChange, userSummaryColumns, type DbOrTx, type UserSummary } from "./common";

type MemberRole = (typeof schema.projectMemberRole.enumValues)[number];

export async function memberRole(projectId: number, userId: number, tx: DbOrTx = db): Promise<MemberRole | null> {
  const [row] = await tx
    .select({ role: schema.projectMembers.role })
    .from(schema.projectMembers)
    .where(and(eq(schema.projectMembers.projectId, projectId), eq(schema.projectMembers.userId, userId)));
  return row?.role ?? null;
}

/** Project ids the actor can see; `null` means unrestricted (admin). */
export const visibleProjectIds = cache(async function visibleProjectIds(actor: Actor): Promise<number[] | null> {
  let userProjectIds: number[] | null = null;
  if (!isAdmin(actor)) {
    const rows = await db
      .select({ id: schema.projectMembers.projectId })
      .from(schema.projectMembers)
      .where(eq(schema.projectMembers.userId, actor.user.id));
    userProjectIds = rows.map((r) => r.id);
  }
  return intersectAllowedProjects(userProjectIds, actor.apiKeyScope);
});

export async function assertCanView(actor: Actor, projectId: number) {
  if (!isProjectAllowedByScope(projectId, actor.apiKeyScope)) throw notFound("Project");
  if (isAdmin(actor)) return;
  if (!(await memberRole(projectId, actor.user.id))) throw notFound("Project");
}

export async function assertCanEditContent(actor: Actor, projectId: number) {
  if (!isProjectAllowedByScope(projectId, actor.apiKeyScope)) throw notFound("Project");
  if (!isAdmin(actor)) {
    const role = await memberRole(projectId, actor.user.id);
    if (!role) throw notFound("Project");
    if (role === "viewer") throw forbidden("Viewers cannot modify this project");
  }
  const [project] = await db
    .select({ status: schema.projects.status })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId));
  if (!project) throw notFound("Project");
  if (project.status === "archived") throw conflict("Archived projects are read-only");
}

export async function assertCanManage(actor: Actor, projectId: number) {
  if (!isProjectAllowedByScope(projectId, actor.apiKeyScope)) throw notFound("Project");
  if (isAdmin(actor)) return;
  const role = await memberRole(projectId, actor.user.id);
  if (!role) throw notFound("Project");
  if (role !== "owner" && role !== "admin") throw forbidden("Only project owners and admins can do this");
}

const taskStats = () =>
  db
    .select({
      projectId: schema.tasks.projectId,
      total: count().as("total"),
      done: sql<number>`count(*) filter (where ${schema.taskStatuses.category} in ('done','cancelled'))`.as("done"),
      overdue: sql<number>`count(*) filter (where ${schema.taskStatuses.category} not in ('done','cancelled') and ${schema.tasks.dueDate} < current_date)`.as(
        "overdue",
      ),
      lastActivity: sql<Date>`max(${schema.tasks.updatedAt})`.as("last_activity"),
    })
    .from(schema.tasks)
    .innerJoin(schema.taskStatuses, eq(schema.taskStatuses.id, schema.tasks.statusId))
    .where(isNull(schema.tasks.deletedAt))
    .groupBy(schema.tasks.projectId)
    .as("ts");

const memberCounts = () =>
  db
    .select({ projectId: schema.projectMembers.projectId, n: count().as("n") })
    .from(schema.projectMembers)
    .groupBy(schema.projectMembers.projectId)
    .as("pm");

export const listProjectsQuery = z.object({
  status: z.enum(["active", "archived", "all"]).default("active"),
  q: z.string().trim().optional(),
  sort: z.enum(["recent", "name", "created"]).default("recent"),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export async function listProjects(actor: Actor, query: z.infer<typeof listProjectsQuery>) {
  const ids = await visibleProjectIds(actor);
  if (ids && ids.length === 0) return [];
  const ts = taskStats();
  const mc = memberCounts();
  const filters = [];
  if (ids) filters.push(inArray(schema.projects.id, ids));
  if (query.status !== "all") filters.push(eq(schema.projects.status, query.status));
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    filters.push(or(ilike(schema.projects.name, like), ilike(schema.projects.key, like)));
  }
  const order =
    query.sort === "name"
      ? [asc(schema.projects.name)]
      : query.sort === "created"
        ? [desc(schema.projects.createdAt)]
        : [desc(sql`greatest(${schema.projects.updatedAt}, coalesce(${ts.lastActivity}, ${schema.projects.updatedAt}))`)];
  const rows = await db
    .select({
      project: schema.projects,
      owner: userSummaryColumns,
      total: ts.total,
      done: ts.done,
      overdue: ts.overdue,
      memberCount: mc.n,
    })
    .from(schema.projects)
    .leftJoin(schema.users, eq(schema.users.id, schema.projects.ownerId))
    .leftJoin(ts, eq(ts.projectId, schema.projects.id))
    .leftJoin(mc, eq(mc.projectId, schema.projects.id))
    .where(and(...filters))
    .orderBy(...order)
    .limit(query.limit ?? 200);
  return rows.map(toProjectDTO);
}

function toProjectDTO(r: {
  project: typeof schema.projects.$inferSelect;
  owner: UserSummary | null;
  total: number | null;
  done: number | null;
  overdue: number | null;
  memberCount: number | null;
}) {
  const { taskSeq: _seq, ...p } = r.project;
  void _seq;
  return {
    ...p,
    weekStartDay: (p.weekStartDay === 0 ? 0 : 1) as 0 | 1,
    workflowRules: (p.workflowRules ?? {}) as ProjectWorkflowRules,
    owner: r.owner,
    stats: {
      total: Number(r.total ?? 0),
      done: Number(r.done ?? 0),
      overdue: Number(r.overdue ?? 0),
      members: Number(r.memberCount ?? 0),
    },
  };
}

export type ProjectDTO = ReturnType<typeof toProjectDTO>;

export async function listProjectNav(actor: Actor) {
  const ids = await visibleProjectIds(actor);
  if (ids && ids.length === 0) return [];
  const filters = [eq(schema.projects.status, "active")];
  if (ids) filters.push(inArray(schema.projects.id, ids));
  const admin = isAdmin(actor);
  const [rows, memberships] = await Promise.all([
    db
      .select({
        id: schema.projects.id,
        key: schema.projects.key,
        name: schema.projects.name,
        color: schema.projects.color,
        icon: schema.projects.icon,
      })
      .from(schema.projects)
      .where(and(...filters))
      .orderBy(desc(schema.projects.updatedAt))
      .limit(50),
    admin
      ? Promise.resolve([])
      : db
          .select({ projectId: schema.projectMembers.projectId, role: schema.projectMembers.role })
          .from(schema.projectMembers)
          .where(eq(schema.projectMembers.userId, actor.user.id)),
  ]);
  const roleByProject = new Map(memberships.map((m) => [m.projectId, m.role]));
  return rows.map((r) => {
    const role = roleByProject.get(r.id);
    return { ...r, canManage: admin || role === "owner" || role === "admin" };
  });
}

export const getProject = cache(async function getProject(actor: Actor, idOrKey: string | number) {
  const where =
    typeof idOrKey === "number" || /^\d+$/.test(idOrKey)
      ? eq(schema.projects.id, Number(idOrKey))
      : eq(schema.projects.key, String(idOrKey).toUpperCase());
  const [row] = await db
    .select({
      project: schema.projects,
      owner: userSummaryColumns,
    })
    .from(schema.projects)
    .leftJoin(schema.users, eq(schema.users.id, schema.projects.ownerId))
    .where(where);
  if (!row) throw notFound("Project");
  await assertCanView(actor, row.project.id);
  const [[stats], [mc], myRole] = await Promise.all([
    db
      .select({
        total: count(),
        done: sql<number>`count(*) filter (where ${schema.taskStatuses.category} in ('done','cancelled'))`,
        overdue: sql<number>`count(*) filter (where ${schema.taskStatuses.category} not in ('done','cancelled') and ${schema.tasks.dueDate} < current_date)`,
      })
      .from(schema.tasks)
      .innerJoin(schema.taskStatuses, eq(schema.taskStatuses.id, schema.tasks.statusId))
      .where(and(eq(schema.tasks.projectId, row.project.id), isNull(schema.tasks.deletedAt))),
    db
      .select({ n: count() })
      .from(schema.projectMembers)
      .where(eq(schema.projectMembers.projectId, row.project.id)),
    memberRole(row.project.id, actor.user.id),
  ]);
  return {
    ...toProjectDTO({
      project: row.project,
      owner: row.owner,
      total: stats?.total ?? 0,
      done: stats?.done ?? 0,
      overdue: stats?.overdue ?? 0,
      memberCount: mc?.n ?? 0,
    }),
    myRole,
    canManage: isAdmin(actor) || myRole === "owner" || myRole === "admin",
  };
});

const projectKey = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .pipe(z.string().regex(/^[A-Z][A-Z0-9]{1,9}$/, "2-10 characters: letters and digits, starting with a letter"));

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish();

const createProjectBase = z.object({
  key: projectKey,
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).nullish(),
  color: z.string().max(16).nullish(),
  icon: z
    .preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim().toLowerCase() : v),
      z
        .string()
        .max(32)
        .refine((v) => isProjectIconKey(v), "Invalid project icon")
        .nullish(),
    ),
  ownerId: z.number().int().optional(),
  departmentId: z.number().int().nullish(),
  startDate: dateStr,
  endDate: dateStr,
  waitingWarnDays: z.number().int().min(1).max(365).default(5),
  waitingEscalateDays: z.number().int().min(1).max(365).default(10),
  weekStartDay: z.union([z.literal(0), z.literal(1)]).default(1),
  workflowRules: z
    .object({
      requireReviewerOnReview: z.boolean().optional(),
      requireEvidenceOnReview: z.boolean().optional(),
      requiredCustomFieldsByType: z
        .record(z.string().trim().min(1).max(40), z.array(z.string().trim().min(1).max(60)).max(50))
        .optional(),
    })
    .default({}),
  memberIds: z.array(z.number().int()).default([]),
});

export const createProjectInput = createProjectBase.refine(
  (v) => v.waitingWarnDays <= v.waitingEscalateDays,
  { message: "waitingWarnDays must be less than or equal to waitingEscalateDays", path: ["waitingEscalateDays"] },
);

async function assertActiveUsers(userIds: number[]) {
  const uniqueIds = [...new Set(userIds)];
  if (!uniqueIds.length) return;
  const rows = await db
    .select({ id: schema.users.id, isActive: schema.users.isActive })
    .from(schema.users)
    .where(inArray(schema.users.id, uniqueIds));
  if (rows.length !== uniqueIds.length) throw notFound("User");
  if (rows.some((r) => !r.isActive)) {
    throw new ApiError("bad_request", "Cannot add a deactivated user to a project");
  }
}

export async function createProject(actor: Actor, input: z.infer<typeof createProjectInput>) {
  if (isProjectScopedKey(actor.apiKeyScope)) {
    throw forbidden("Project-scoped API keys cannot create projects");
  }
  const ownerId = isAdmin(actor) ? (input.ownerId ?? actor.user.id) : actor.user.id;
  await assertActiveUsers([ownerId, ...input.memberIds]);
  const [dupe] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.key, input.key));
  if (dupe) throw conflict(`Project key ${input.key} is already in use`);
  const id = await db.transaction(async (tx) => {
    const { memberIds, ...values } = input;
    const [row] = await tx
      .insert(schema.projects)
      .values({ ...values, ownerId, createdById: actor.user.id })
      .returning({ id: schema.projects.id });
    const members = new Set([ownerId, actor.user.id, ...memberIds]);
    await tx.insert(schema.projectMembers).values(
      [...members].map((userId) => ({
        projectId: row.id,
        userId,
        role: userId === ownerId ? ("owner" as const) : ("member" as const),
      })),
    );
    await logChange(tx, actor, { entityType: "project", entityId: row.id, projectId: row.id, action: "created" });
    return row.id;
  });
  return getProject(actor, id);
}

export const updateProjectInput = createProjectBase.omit({ key: true, memberIds: true }).partial();

export async function updateProject(actor: Actor, id: number, input: z.infer<typeof updateProjectInput>) {
  await assertCanManage(actor, id);
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(schema.projects).where(eq(schema.projects.id, id)).for("update");
    if (!before) throw notFound("Project");
    if (before.status === "archived") throw conflict("Archived projects are read-only");
    const nextWarn = input.waitingWarnDays ?? before.waitingWarnDays;
    const nextEscalate = input.waitingEscalateDays ?? before.waitingEscalateDays;
    if (nextWarn > nextEscalate) {
      throw new ApiError("validation_failed", "waitingWarnDays must be less than or equal to waitingEscalateDays", [
        { path: "waitingEscalateDays", message: "Must be greater than or equal to waitingWarnDays" },
      ]);
    }
    if (input.ownerId !== undefined && input.ownerId !== before.ownerId) {
      if (!isAdmin(actor) && before.ownerId !== actor.user.id) {
        throw forbidden("Only the project owner or an administrator can transfer project ownership");
      }
      const [nextOwner] = await tx
        .select({ id: schema.users.id, isActive: schema.users.isActive })
        .from(schema.users)
        .where(eq(schema.users.id, input.ownerId));
      if (!nextOwner) throw notFound("User");
      if (!nextOwner.isActive) {
        throw new ApiError("bad_request", "Cannot transfer ownership to a deactivated user");
      }
    }
    await tx.update(schema.projects).set(input).where(eq(schema.projects.id, id));
    if (input.ownerId && input.ownerId !== before.ownerId) {
      await tx
        .insert(schema.projectMembers)
        .values({ projectId: id, userId: input.ownerId, role: "owner" })
        .onConflictDoUpdate({
          target: [schema.projectMembers.projectId, schema.projectMembers.userId],
          set: { role: "owner" },
        });
      if (before.ownerId) {
        await tx
          .update(schema.projectMembers)
          .set({ role: "admin" })
          .where(and(eq(schema.projectMembers.projectId, id), eq(schema.projectMembers.userId, before.ownerId)));
      }
    }
    const changes = Object.entries(input)
      .filter(([k, v]) => {
        if (v === undefined) return false;
        const prev = (before as Record<string, unknown>)[k];
        if (k === "workflowRules") return JSON.stringify(prev ?? {}) !== JSON.stringify(v ?? {});
        return prev !== v;
      })
      .map(([field, to]) => ({ field, from: (before as Record<string, unknown>)[field] ?? null, to }));
    if (changes.length) await logChange(tx, actor, { entityType: "project", entityId: id, projectId: id, action: "updated", changes });
  });
  return getProject(actor, id);
}

export async function setArchived(actor: Actor, id: number, archived: boolean) {
  await assertCanManage(actor, id);
  const [row] = await db
    .update(schema.projects)
    .set({ status: archived ? "archived" : "active", archivedAt: archived ? new Date() : null })
    .where(eq(schema.projects.id, id))
    .returning({ id: schema.projects.id });
  if (!row) throw notFound("Project");
  await logChange(db, actor, { entityType: "project", entityId: id, projectId: id, action: archived ? "archived" : "restored" });
  return getProject(actor, id);
}

export async function deleteProject(actor: Actor, id: number) {
  await assertCanManage(actor, id);
  const [p] = await db.select().from(schema.projects).where(eq(schema.projects.id, id));
  if (!p) throw notFound("Project");
  if (!isAdmin(actor) && p.ownerId !== actor.user.id) {
    throw forbidden("Only the project owner or an administrator can delete this project");
  }
  if (p.status !== "archived") throw new ApiError("conflict", "Archive the project before deleting it");
  await db.delete(schema.projects).where(eq(schema.projects.id, id));
}

export async function listMembers(actor: Actor, projectId: number) {
  await assertCanView(actor, projectId);
  return db
    .select({
      ...userSummaryColumns,
      title: schema.users.title,
      role: schema.projectMembers.role,
      joinedAt: schema.projectMembers.joinedAt,
    })
    .from(schema.projectMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.projectMembers.userId))
    .where(eq(schema.projectMembers.projectId, projectId))
    .orderBy(asc(schema.projectMembers.joinedAt));
}

export const memberInput = z.object({
  userId: z.number().int(),
  role: z.enum(["admin", "member", "viewer"]).default("member"),
});

export async function addMember(actor: Actor, projectId: number, input: z.infer<typeof memberInput>) {
  await assertCanManage(actor, projectId);
  const [project] = await db
    .select({ ownerId: schema.projects.ownerId, status: schema.projects.status })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId));
  if (!project) throw notFound("Project");
  if (project.status === "archived") throw conflict("Archived projects are read-only");
  await assertActiveUsers([input.userId]);
  const existingRole = await memberRole(projectId, input.userId);
  if (existingRole === "owner" || project.ownerId === input.userId) {
    throw new ApiError("bad_request", "Cannot change the project owner's role; transfer ownership instead");
  }
  await db
    .insert(schema.projectMembers)
    .values({ projectId, ...input })
    .onConflictDoUpdate({ target: [schema.projectMembers.projectId, schema.projectMembers.userId], set: { role: input.role } });
  await logChange(db, actor, {
    entityType: "project",
    entityId: projectId,
    projectId,
    action: "member_added",
    meta: { userId: input.userId, role: input.role },
  });
  return listMembers(actor, projectId);
}

export async function removeMember(actor: Actor, projectId: number, userId: number) {
  await assertCanManage(actor, projectId);
  const [project] = await db
    .select({ ownerId: schema.projects.ownerId, status: schema.projects.status })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId));
  if (!project) throw notFound("Project");
  if (project.status === "archived") throw conflict("Archived projects are read-only");
  const role = await memberRole(projectId, userId);
  if (role === "owner" || project.ownerId === userId) {
    throw new ApiError("bad_request", "Transfer ownership before removing the owner");
  }
  await db
    .delete(schema.projectMembers)
    .where(and(eq(schema.projectMembers.projectId, projectId), eq(schema.projectMembers.userId, userId)));
  await logChange(db, actor, { entityType: "project", entityId: projectId, projectId, action: "member_removed", meta: { userId } });
}
