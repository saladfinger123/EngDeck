import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, gt, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db, schema } from "@/db";
import type { FieldChange } from "@/db/schema";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";
import { logChange } from "./common";
import { notify } from "./notifications";
import { memberRole, visibleProjectIds } from "./projects";
import { excerpt, tiptapText } from "./rich-text";

const D = schema.docs;
const author = alias(schema.users, "doc_author");
const editor = alias(schema.users, "doc_editor");

export type DocScope = (typeof schema.docScope.enumValues)[number];
type DocRow = typeof D.$inferSelect;

/** Non-deleted docs the actor may read: org and department docs are open to everyone, project docs to members. */
async function visibleWhere(actor: Actor): Promise<SQL> {
  const base = isNull(D.deletedAt);
  if (isAdmin(actor)) return base;
  const ids = await visibleProjectIds(actor);
  return and(base, or(ne(D.scope, "project"), ids?.length ? inArray(D.projectId, ids) : sql`false`))!;
}

async function canEditScope(actor: Actor, scope: DocScope, departmentId: number | null, projectId: number | null) {
  if (isAdmin(actor)) return true;
  if (scope === "org") return true;
  if (scope === "department") return departmentId != null && actor.user.departmentId === departmentId;
  if (projectId == null) return false;
  const role = await memberRole(projectId, actor.user.id);
  if (!role || role === "viewer") return false;
  const [p] = await db.select({ status: schema.projects.status }).from(schema.projects).where(eq(schema.projects.id, projectId));
  return p?.status === "active";
}

async function canEditDoc(actor: Actor, doc: DocRow) {
  if (doc.authorId === actor.user.id && doc.scope !== "project") return true;
  return canEditScope(actor, doc.scope, doc.departmentId, doc.projectId);
}

async function loadVisible(actor: Actor, id: number) {
  const [row] = await db.select().from(D).where(and(eq(D.id, id), await visibleWhere(actor)));
  if (!row) throw notFound("Document");
  return row;
}

const listColumns = {
  id: D.id,
  parentId: D.parentId,
  scope: D.scope,
  departmentId: D.departmentId,
  projectId: D.projectId,
  title: D.title,
  sortOrder: D.sortOrder,
  updatedAt: D.updatedAt,
};

export async function listDocTree(actor: Actor, opts: { projectId?: number } = {}) {
  const where = [await visibleWhere(actor)];
  if (opts.projectId) where.push(eq(D.projectId, opts.projectId), eq(D.scope, "project"));
  return db
    .select(listColumns)
    .from(D)
    .where(and(...where))
    .orderBy(asc(D.sortOrder), asc(D.id));
}

export type DocTreeNode = Awaited<ReturnType<typeof listDocTree>>[number];

/** Departments and projects that can hold docs, for the knowledge-base sidebar and the create dialog. */
export async function docSpaces(actor: Actor) {
  const ids = await visibleProjectIds(actor);
  const admin = isAdmin(actor);
  const [departments, projects, memberships] = await Promise.all([
    db
      .select({ id: schema.departments.id, name: schema.departments.name, parentId: schema.departments.parentId })
      .from(schema.departments)
      .orderBy(asc(schema.departments.sortOrder), asc(schema.departments.id)),
    ids && !ids.length
      ? Promise.resolve([])
      : db
          .select({ id: schema.projects.id, key: schema.projects.key, name: schema.projects.name, color: schema.projects.color, status: schema.projects.status })
          .from(schema.projects)
          .where(ids ? inArray(schema.projects.id, ids) : undefined)
          .orderBy(asc(schema.projects.status), desc(schema.projects.updatedAt)),
    admin || (ids && !ids.length)
      ? Promise.resolve([])
      : db
          .select({ projectId: schema.projectMembers.projectId, role: schema.projectMembers.role })
          .from(schema.projectMembers)
          .where(eq(schema.projectMembers.userId, actor.user.id)),
  ]);
  const roleByProject = new Map(memberships.map((m) => [m.projectId, m.role]));
  return {
    departments: departments.map((d) => ({ ...d, canCreate: admin || actor.user.departmentId === d.id })),
    projects: projects.map((p) => {
      const role = roleByProject.get(p.id);
      return { ...p, canCreate: admin || (p.status === "active" && !!role && role !== "viewer") };
    }),
  };
}

export type DocSpaces = Awaited<ReturnType<typeof docSpaces>>;

const itemSelection = {
  doc: listColumns,
  contentText: D.contentText,
  updatedBy: { id: editor.id, username: editor.username, displayName: editor.displayName, avatarColor: editor.avatarColor },
  project: { id: schema.projects.id, key: schema.projects.key, name: schema.projects.name, color: schema.projects.color },
  department: { id: schema.departments.id, name: schema.departments.name },
};

function itemQuery() {
  return db
    .select(itemSelection)
    .from(D)
    .leftJoin(editor, eq(editor.id, D.updatedById))
    .leftJoin(schema.projects, eq(schema.projects.id, D.projectId))
    .leftJoin(schema.departments, eq(schema.departments.id, D.departmentId));
}

type ItemRow = Awaited<ReturnType<typeof itemQuery>>[number];

const toItem = (r: ItemRow, extra: { at?: Date } = {}) => ({
  ...r.doc,
  excerpt: excerpt(r.contentText),
  updatedBy: r.updatedBy,
  project: r.project,
  department: r.department,
  at: extra.at ?? r.doc.updatedAt,
});

export type DocListItem = ReturnType<typeof toItem>;

export const listDocsQuery = z.object({
  view: z.enum(["recent", "favorites", "following", "visited"]).default("recent"),
  q: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export async function listDocs(actor: Actor, query: z.infer<typeof listDocsQuery>) {
  const where = [await visibleWhere(actor)];
  if (query.q) {
    const like = `%${query.q}%`;
    where.push(or(ilike(D.title, like), ilike(D.contentText, like))!);
  }
  const me = actor.user.id;
  if (query.view === "recent") {
    const rows = await itemQuery()
      .where(and(...where))
      .orderBy(desc(D.updatedAt))
      .limit(query.limit);
    return rows.map((r) => toItem(r));
  }
  const table = query.view === "favorites" ? schema.docFavorites : query.view === "following" ? schema.docFollows : schema.docVisits;
  const at = query.view === "visited" ? schema.docVisits.visitedAt : (table as typeof schema.docFavorites).createdAt;
  const rows = await db
    .select({ ...itemSelection, at })
    .from(table)
    .innerJoin(D, eq(D.id, table.docId))
    .leftJoin(editor, eq(editor.id, D.updatedById))
    .leftJoin(schema.projects, eq(schema.projects.id, D.projectId))
    .leftJoin(schema.departments, eq(schema.departments.id, D.departmentId))
    .where(and(eq(table.userId, me), ...where))
    .orderBy(desc(at))
    .limit(query.limit);
  return rows.map((r) => toItem(r, { at: r.at }));
}

async function ancestors(doc: DocRow): Promise<{ id: number; title: string }[]> {
  if (!doc.parentId) return [];
  const rows = await db.execute<{ id: number; title: string }>(sql`
    with recursive tree(id, title, parent_id, depth, visited) as (
      select d.id, d.title, d.parent_id, 1, array[d.id]
      from ${D} d
      where d.id = ${doc.parentId} and d.deleted_at is null
      union all
      select d.id, d.title, d.parent_id, tree.depth + 1, tree.visited || d.id
      from ${D} d
      join tree on d.id = tree.parent_id
      where d.deleted_at is null
        and tree.depth < 20
        and not (d.id = any(tree.visited))
    )
    select id, title from tree order by depth desc
  `);
  return rows.map((r) => ({ id: Number(r.id), title: String(r.title) }));
}

async function loadDoc(actor: Actor, id: number) {
  await loadVisible(actor, id);
  const [r] = await db
    .select({
      doc: D,
      author: { id: author.id, username: author.username, displayName: author.displayName, avatarColor: author.avatarColor },
      updatedBy: itemSelection.updatedBy,
      project: itemSelection.project,
      department: itemSelection.department,
    })
    .from(D)
    .leftJoin(author, eq(author.id, D.authorId))
    .leftJoin(editor, eq(editor.id, D.updatedById))
    .leftJoin(schema.projects, eq(schema.projects.id, D.projectId))
    .leftJoin(schema.departments, eq(schema.departments.id, D.departmentId))
    .where(eq(D.id, id));
  const me = actor.user.id;
  const [children, [fav], [follow], [followers], path, canEdit] = await Promise.all([
    db
      .select({ id: D.id, title: D.title, updatedAt: D.updatedAt })
      .from(D)
      .where(and(eq(D.parentId, id), isNull(D.deletedAt)))
      .orderBy(asc(D.sortOrder), asc(D.id)),
    db.select({ x: sql`1` }).from(schema.docFavorites).where(and(eq(schema.docFavorites.docId, id), eq(schema.docFavorites.userId, me))),
    db.select({ x: sql`1` }).from(schema.docFollows).where(and(eq(schema.docFollows.docId, id), eq(schema.docFollows.userId, me))),
    db.select({ n: sql<number>`count(*)` }).from(schema.docFollows).where(eq(schema.docFollows.docId, id)),
    ancestors(r.doc),
    canEditDoc(actor, r.doc),
  ]);
  return {
    id: r.doc.id,
    title: r.doc.title,
    scope: r.doc.scope,
    parentId: r.doc.parentId,
    departmentId: r.doc.departmentId,
    projectId: r.doc.projectId,
    content: r.doc.content as Record<string, unknown> | null,
    contentText: r.doc.contentText,
    createdAt: r.doc.createdAt,
    updatedAt: r.doc.updatedAt,
    author: r.author,
    updatedBy: r.updatedBy,
    project: r.project,
    department: r.department,
    path,
    children,
    isFavorite: !!fav,
    isFollowing: !!follow,
    followerCount: Number(followers?.n ?? 0),
    canEdit,
  };
}

export const getDoc = cache(loadDoc);

export type DocDTO = Awaited<ReturnType<typeof getDoc>>;

const tiptapDoc = z.object({ type: z.literal("doc") }).passthrough();

export const createDocInput = z.object({
  title: z.string().trim().min(1).max(300),
  scope: z.enum(["org", "department", "project"]).default("org"),
  departmentId: z.number().int().positive().nullish(),
  projectId: z.number().int().positive().nullish(),
  parentId: z.number().int().positive().nullish(),
  content: tiptapDoc.nullish(),
});

export async function createDoc(actor: Actor, input: z.infer<typeof createDocInput>) {
  let { scope } = input;
  let departmentId = input.departmentId ?? null;
  let projectId = input.projectId ?? null;
  if (input.parentId) {
    const parent = await loadVisible(actor, input.parentId);
    ({ scope, departmentId, projectId } = parent);
    if (!(await canEditDoc(actor, parent))) throw forbidden("You cannot add pages here");
  } else {
    if (scope === "department" && !departmentId) throw new ApiError("validation_failed", "departmentId is required", [{ path: "departmentId" }]);
    if (scope === "project" && !projectId) throw new ApiError("validation_failed", "projectId is required", [{ path: "projectId" }]);
    if (scope !== "department") departmentId = null;
    if (scope !== "project") projectId = null;
    if (!(await canEditScope(actor, scope, departmentId, projectId))) throw forbidden("You cannot create documents in this space");
  }
  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${D.sortOrder}), 0)` })
    .from(D)
    .where(input.parentId ? eq(D.parentId, input.parentId) : and(isNull(D.parentId), eq(D.scope, scope)));
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(D)
      .values({
        title: input.title,
        scope,
        departmentId,
        projectId,
        parentId: input.parentId ?? null,
        content: input.content ?? null,
        contentText: input.content ? tiptapText(input.content) : null,
        authorId: actor.user.id,
        updatedById: actor.user.id,
        sortOrder: Number(max) + 1,
      })
      .returning({ id: D.id });
    await tx.insert(schema.docFollows).values({ userId: actor.user.id, docId: row.id }).onConflictDoNothing();
    await logChange(tx, actor, { entityType: "doc", entityId: row.id, projectId, action: "created", meta: { title: input.title } });
    return row.id;
  });
  return loadDoc(actor, id);
}

export const updateDocInput = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  content: tiptapDoc.nullish(),
  expectedUpdatedAt: z.iso.datetime().optional(),
  parentId: z.number().int().positive().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

/** Repeated saves by the same person within this window collapse into one activity entry and one notification. */
const EDIT_SESSION_MS = 10 * 60_000;

export async function updateDoc(actor: Actor, id: number, input: z.infer<typeof updateDocInput>) {
  const before = await loadVisible(actor, id);
  if (!(await canEditDoc(actor, before))) throw forbidden("You cannot edit this document");
  if (input.expectedUpdatedAt && before.updatedAt.toISOString() !== input.expectedUpdatedAt) {
    throw new ApiError("conflict", "This document has changed. Reload it and try again.");
  }
  const patch: Partial<typeof D.$inferInsert> = { updatedById: actor.user.id };
  if (input.title !== undefined) patch.title = input.title;
  if (input.content !== undefined) {
    patch.content = input.content;
    patch.contentText = input.content ? tiptapText(input.content) : null;
  }
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
  if (input.parentId !== undefined && input.parentId !== before.parentId) {
    if (input.parentId) {
      const parent = await loadVisible(actor, input.parentId);
      if (parent.scope !== before.scope || parent.projectId !== before.projectId || parent.departmentId !== before.departmentId) {
        throw new ApiError("bad_request", "A page can only move within its own space");
      }
      const chain = [parent.id, ...(await ancestors(parent)).map((a) => a.id)];
      if (chain.includes(id)) throw new ApiError("bad_request", "A page cannot be moved under itself");
    }
    patch.parentId = input.parentId;
  }
  const changes: FieldChange[] = [];
  if (patch.title !== undefined && patch.title !== before.title) changes.push({ field: "title", from: before.title, to: patch.title });
  if (patch.content !== undefined) changes.push({ field: "content", from: null, to: null });

  await db.transaction(async (tx) => {
    const updated = await tx.update(D).set(patch).where(and(
      eq(D.id, id),
      input.expectedUpdatedAt
        ? sql`date_trunc('milliseconds', ${D.updatedAt}) = ${input.expectedUpdatedAt}::timestamptz`
        : undefined,
    )).returning({ id: D.id });
    if (!updated.length) throw new ApiError("conflict", "This document has changed. Reload it and try again.");
    if (!changes.length) return;
    const [recent] = await tx
      .select({ id: schema.changeLogs.id })
      .from(schema.changeLogs)
      .where(
        and(
          eq(schema.changeLogs.entityType, "doc"),
          eq(schema.changeLogs.entityId, id),
          eq(schema.changeLogs.actorId, actor.user.id),
          eq(schema.changeLogs.action, "updated"),
          gt(schema.changeLogs.createdAt, new Date(Date.now() - EDIT_SESSION_MS)),
        ),
      )
      .limit(1);
    if (recent) return;
    const title = patch.title ?? before.title;
    await logChange(tx, actor, { entityType: "doc", entityId: id, projectId: before.projectId, action: "updated", changes, meta: { title } });
    const followers = await tx.select({ id: schema.docFollows.userId }).from(schema.docFollows).where(eq(schema.docFollows.docId, id));
    await notify(tx, actor, { userIds: followers.map((f) => f.id), type: "doc_updated", entityType: "doc", entityId: id, data: { docId: id, title } });
  });
  return loadDoc(actor, id);
}

export async function deleteDoc(actor: Actor, id: number) {
  const doc = await loadVisible(actor, id);
  if (!(await canEditDoc(actor, doc))) throw forbidden("You cannot delete this document");
  const ids = [id];
  for (let frontier = [id]; frontier.length; ) {
    const kids = await db.select({ id: D.id }).from(D).where(and(inArray(D.parentId, frontier), isNull(D.deletedAt)));
    frontier = kids.map((k) => k.id);
    ids.push(...frontier);
  }
  await db.transaction(async (tx) => {
    await tx.update(D).set({ deletedAt: new Date() }).where(inArray(D.id, ids));
    await logChange(tx, actor, { entityType: "doc", entityId: id, projectId: doc.projectId, action: "deleted", meta: { title: doc.title, count: ids.length } });
  });
  return { deleted: ids.length };
}

export async function setDocFlag(actor: Actor, id: number, flag: "favorite" | "follow", on: boolean) {
  await loadVisible(actor, id);
  const table = flag === "favorite" ? schema.docFavorites : schema.docFollows;
  if (on) await db.insert(table).values({ userId: actor.user.id, docId: id }).onConflictDoNothing();
  else await db.delete(table).where(and(eq(table.userId, actor.user.id), eq(table.docId, id)));
  return { [flag === "favorite" ? "isFavorite" : "isFollowing"]: on };
}

export async function recordDocVisit(actor: Actor, id: number) {
  await db
    .insert(schema.docVisits)
    .values({ userId: actor.user.id, docId: id })
    .onConflictDoUpdate({ target: [schema.docVisits.userId, schema.docVisits.docId], set: { visitedAt: new Date() } });
}

/** Docs the actor can see, for pickers and global search. */
export async function searchDocs(actor: Actor, q: string, limit = 10) {
  return listDocs(actor, { view: "recent", q, limit });
}
