import "server-only";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { SavedViewConfig } from "@/db/schema";
import { DISCIPLINE_CODE_RE } from "@/lib/doc-engineering";
import { isProjectAllowedByScope, isProjectScopedKey } from "../api-key-scope";
import { isAdmin, type Actor } from "../auth";
import { forbidden, notFound } from "../errors";
import { userSummaryColumns, type UserSummary } from "./common";
import { assertCanManage, assertCanView, memberRole, visibleProjectIds } from "./projects";

const V = schema.savedViews;

export const VIEW_TYPES = ["list", "board", "timeline", "calendar"] as const;
export type SavedViewType = (typeof VIEW_TYPES)[number];

export const savedViewConfigInput = z.object({
  status: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  assignee: z.union([z.number().int().positive(), z.literal("me"), z.literal("unassigned")]).optional(),
  priority: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  type: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  discipline: z.array(z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE)).max(30).optional(),
  milestoneId: z.number().int().positive().nullable().optional(),
  waitingOnly: z.boolean().optional(),
  overdueOnly: z.boolean().optional(),
  dueThisWeek: z.boolean().optional(),
  externalPartyId: z.number().int().positive().nullable().optional(),
  search: z.string().trim().max(200).optional(),
  sortBy: z.enum(["updated_at", "due_date", "priority", "created_at", "waiting_since", "number"]).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
  groupBy: z.enum(["none", "status", "assignee", "priority", "discipline", "milestone", "external_party"]).optional(),
  columns: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
});

export const listSavedViewsQuery = z.object({
  projectId: z.coerce.number().int().positive().optional(),
  project: z.string().trim().min(1).max(40).optional(),
  scope: z.enum(["all", "personal", "shared"]).default("all"),
});

export const createSavedViewInput = z.object({
  projectId: z.number().int().positive().nullish(),
  name: z.string().trim().min(1).max(120),
  isShared: z.boolean().default(false),
  viewType: z.enum(VIEW_TYPES).default("list"),
  config: savedViewConfigInput.default({}),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});

export const updateSavedViewInput = createSavedViewInput.omit({ projectId: true }).partial();

export type SavedViewDTO = {
  id: number;
  projectId: number | null;
  ownerId: number;
  owner: UserSummary | null;
  name: string;
  isShared: boolean;
  viewType: SavedViewType;
  config: SavedViewConfig;
  sortOrder: number;
  canEdit: boolean;
  createdAt: Date;
  updatedAt: Date;
};

async function resolveProjectIdRef(projectId?: number, projectRef?: string): Promise<number | undefined> {
  if (projectId != null) return projectId;
  if (!projectRef) return undefined;
  if (/^\d+$/.test(projectRef)) return Number(projectRef);
  const [p] = await db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(eq(schema.projects.key, projectRef.toUpperCase()));
  if (!p) throw notFound("Project");
  return p.id;
}

async function canManageViewProject(actor: Actor, projectId: number | null): Promise<boolean> {
  if (isAdmin(actor)) return true;
  if (projectId == null) return false;
  const role = await memberRole(projectId, actor.user.id);
  return role === "owner" || role === "admin";
}

function toSavedViewDTO(
  row: typeof V.$inferSelect,
  owner: UserSummary | null,
  canEdit: boolean,
): SavedViewDTO {
  return {
    id: row.id,
    projectId: row.projectId ?? null,
    ownerId: row.ownerId,
    owner,
    name: row.name,
    isShared: row.isShared,
    viewType: (VIEW_TYPES.includes(row.viewType as SavedViewType) ? row.viewType : "list") as SavedViewType,
    config: (row.config ?? {}) as SavedViewConfig,
    sortOrder: row.sortOrder,
    canEdit,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listSavedViews(
  actor: Actor,
  rawQuery: z.input<typeof listSavedViewsQuery> = {},
): Promise<SavedViewDTO[]> {
  const query = listSavedViewsQuery.parse(rawQuery);
  const projectId = await resolveProjectIdRef(query.projectId, query.project);

  if (projectId != null) {
    await assertCanView(actor, projectId);
    const scopeFilter =
      query.scope === "personal"
        ? and(eq(V.ownerId, actor.user.id), eq(V.isShared, false))
        : query.scope === "shared"
          ? eq(V.isShared, true)
          : or(eq(V.ownerId, actor.user.id), eq(V.isShared, true));
    const rows = await db
      .select({ view: V, owner: userSummaryColumns })
      .from(V)
      .leftJoin(schema.users, eq(schema.users.id, V.ownerId))
      .where(and(eq(V.projectId, projectId), scopeFilter))
      .orderBy(asc(V.sortOrder), asc(V.id));
    const canManageProj = await canManageViewProject(actor, projectId);
    return rows.map((r) =>
      toSavedViewDTO(
        r.view,
        r.owner,
        r.view.isShared ? canManageProj : r.view.ownerId === actor.user.id,
      ),
    );
  }

  const visible = await visibleProjectIds(actor);
  const scopedKey = isProjectScopedKey(actor.apiKeyScope);
  const projectCond =
    visible === null
      ? undefined
      : visible.length === 0
        ? (scopedKey ? undefined : isNull(V.projectId))
        : scopedKey
          ? inArray(V.projectId, visible)
          : or(isNull(V.projectId), inArray(V.projectId, visible));

  if (scopedKey && visible && visible.length === 0) return [];

  const visibilityFilter =
    query.scope === "personal"
      ? and(eq(V.ownerId, actor.user.id), eq(V.isShared, false))
      : query.scope === "shared"
        ? eq(V.isShared, true)
        : or(eq(V.ownerId, actor.user.id), eq(V.isShared, true));

  const rows = await db
    .select({ view: V, owner: userSummaryColumns })
    .from(V)
    .leftJoin(schema.users, eq(schema.users.id, V.ownerId))
    .where(and(visibilityFilter, projectCond))
    .orderBy(asc(V.sortOrder), asc(V.id));

  const sharedProjIds = [...new Set(rows.filter((r) => r.view.isShared && r.view.projectId != null).map((r) => r.view.projectId!))];
  const manageSet = new Set<number>();
  if (isAdmin(actor)) {
    sharedProjIds.forEach((id) => manageSet.add(id));
  } else if (sharedProjIds.length) {
    const memberships = await db
      .select({ projectId: schema.projectMembers.projectId, role: schema.projectMembers.role })
      .from(schema.projectMembers)
      .where(and(eq(schema.projectMembers.userId, actor.user.id), inArray(schema.projectMembers.projectId, sharedProjIds)));
    for (const m of memberships) {
      if (m.role === "owner" || m.role === "admin") manageSet.add(m.projectId);
    }
  }

  return rows.map((r) => {
    const canEdit = r.view.isShared
      ? r.view.projectId == null
        ? isAdmin(actor)
        : manageSet.has(r.view.projectId)
      : r.view.ownerId === actor.user.id;
    return toSavedViewDTO(r.view, r.owner, canEdit);
  });
}

export async function getSavedView(actor: Actor, id: number): Promise<SavedViewDTO> {
  const [row] = await db
    .select({ view: V, owner: userSummaryColumns })
    .from(V)
    .leftJoin(schema.users, eq(schema.users.id, V.ownerId))
    .where(eq(V.id, id));
  if (!row) throw notFound("Saved view");
  if (row.view.projectId != null) {
    await assertCanView(actor, row.view.projectId);
  } else if (isProjectScopedKey(actor.apiKeyScope)) {
    throw notFound("Saved view");
  }
  if (!row.view.isShared && row.view.ownerId !== actor.user.id) {
    throw notFound("Saved view");
  }
  const canEdit = row.view.isShared
    ? await canManageViewProject(actor, row.view.projectId)
    : row.view.ownerId === actor.user.id;
  return toSavedViewDTO(row.view, row.owner, canEdit);
}

export async function createSavedView(
  actor: Actor,
  rawInput: z.input<typeof createSavedViewInput>,
): Promise<SavedViewDTO> {
  const input = createSavedViewInput.parse(rawInput);
  const projectId = input.projectId ?? null;
  if (projectId != null) {
    await assertCanView(actor, projectId);
    if (input.isShared) {
      await assertCanManage(actor, projectId);
    }
  } else {
    if (isProjectScopedKey(actor.apiKeyScope)) {
      throw forbidden("Project-scoped API keys cannot create global saved views");
    }
    if (input.isShared && !isAdmin(actor)) {
      throw forbidden("Only administrators can create shared global views");
    }
  }

  const [createdRow] = await db
    .insert(V)
    .values({
      projectId,
      ownerId: actor.user.id,
      name: input.name,
      isShared: input.isShared,
      viewType: input.viewType,
      config: input.config as SavedViewConfig,
      sortOrder: input.sortOrder,
    })
    .returning();

  return getSavedView(actor, createdRow.id);
}

export async function updateSavedView(
  actor: Actor,
  id: number,
  rawInput: z.input<typeof updateSavedViewInput>,
): Promise<SavedViewDTO> {
  const input = updateSavedViewInput.parse(rawInput);
  const [existing] = await db.select().from(V).where(eq(V.id, id));
  if (!existing) throw notFound("Saved view");
  if (existing.projectId != null) {
    if (!isProjectAllowedByScope(existing.projectId, actor.apiKeyScope)) throw notFound("Saved view");
    await assertCanView(actor, existing.projectId);
  } else if (isProjectScopedKey(actor.apiKeyScope)) {
    throw notFound("Saved view");
  }

  const canManageScope = await canManageViewProject(actor, existing.projectId);
  const isOwner = existing.ownerId === actor.user.id;
  if (!isOwner && !(existing.isShared && canManageScope)) {
    throw forbidden("You cannot modify this saved view");
  }
  const nextShared = input.isShared ?? existing.isShared;
  if (nextShared && !canManageScope) {
    throw forbidden("Only project owners, project admins, or administrators can share views");
  }

  const patch: Partial<typeof V.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.isShared !== undefined) patch.isShared = input.isShared;
  if (input.viewType !== undefined) patch.viewType = input.viewType;
  if (input.config !== undefined) patch.config = input.config as SavedViewConfig;
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;

  if (Object.keys(patch).length > 0) {
    await db.update(V).set(patch).where(eq(V.id, id));
  }
  return getSavedView(actor, id);
}

export async function deleteSavedView(actor: Actor, id: number): Promise<void> {
  const [existing] = await db.select().from(V).where(eq(V.id, id));
  if (!existing) throw notFound("Saved view");
  if (existing.projectId != null) {
    if (!isProjectAllowedByScope(existing.projectId, actor.apiKeyScope)) throw notFound("Saved view");
    await assertCanView(actor, existing.projectId);
  } else if (isProjectScopedKey(actor.apiKeyScope)) {
    throw notFound("Saved view");
  }
  const canManageScope = await canManageViewProject(actor, existing.projectId);
  const isOwner = existing.ownerId === actor.user.id;
  if (!isOwner && !(existing.isShared && canManageScope)) {
    throw forbidden("You cannot delete this saved view");
  }
  await db.delete(V).where(eq(V.id, id));
}
