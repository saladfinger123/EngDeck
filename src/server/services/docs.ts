import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, gt, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db, schema } from "@/db";
import type { FieldChange } from "@/db/schema";
import {
  DISCIPLINE_CODE_RE,
  DOC_AI_POLICIES,
  DOC_STATUSES,
  DOC_TYPES,
  PROJECT_DOC_SKELETON,
  appendTiptapNodes,
  buildProjectBriefMarkdown,
  buildTaskDistillMarkdown,
  buildWikiIndexMarkdown,
  buildWikiLogMarkdown,
  buildWikiSchemaMarkdown,
  checkAiPolicyViolation,
  extractInternalDocIds,
  recommendedFolderTitleForDocType,
} from "@/lib/doc-engineering";
import { isProjectAllowedByScope, isProjectScopedKey } from "../api-key-scope";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";
import { escapeLike, logChange, type DbOrTx } from "./common";
import { orgDeleteOrMoveAllowed, projectScopedBlocksNonProject } from "./doc-acl";
import { shouldSnapshotDoc } from "./doc-snapshot";
import { assertValidDisciplineCode } from "./disciplines";
import { notify } from "./notifications";
import { assertCanEditContent, getProject, memberRole, visibleProjectIds } from "./projects";
import { coerceTiptapContent, excerpt, htmlText, markdownToTiptap, tiptapText, tiptapToMarkdown } from "./rich-text";

const D = schema.docs;
const DR = schema.docRevisions;
const DL = schema.docLinks;

type DbExecutor = Pick<typeof db, "select" | "insert" | "delete">;

export async function syncDocLinks(
  tx: DbExecutor,
  fromDocId: number,
  content: Record<string, unknown> | null | undefined,
  contentText: string | null | undefined,
) {
  await tx.delete(DL).where(eq(DL.fromDocId, fromDocId));
  const candidateIds = extractInternalDocIds(content, contentText, fromDocId);
  if (!candidateIds.length) return;
  const existing = await tx.select({ id: D.id }).from(D).where(inArray(D.id, candidateIds));
  if (!existing.length) return;
  await tx
    .insert(DL)
    .values(existing.map((r) => ({ fromDocId, toDocId: r.id })))
    .onConflictDoNothing();
}
const author = alias(schema.users, "doc_author");
const editor = alias(schema.users, "doc_editor");
const revAuthor = alias(schema.users, "doc_rev_author");
const supersededTarget = alias(schema.docs, "doc_superseded_target");

export type DocScope = (typeof schema.docScope.enumValues)[number];
type DocRow = typeof D.$inferSelect;

const isoDateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
  .refine((v) => {
    const [y, m, d] = v.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
  }, "Invalid calendar date");

const booleanQuery = z.preprocess((val) => {
  if (val === undefined || val === null || val === "") return undefined;
  if (typeof val === "boolean") return val;
  if (val === "true" || val === "1") return true;
  if (val === "false" || val === "0") return false;
  return val;
}, z.boolean().optional());

/** Non-deleted docs the actor may read: org and discipline/department docs are open to everyone, project docs to members (intersected with API key allowedProjectIds). */
async function visibleWhere(actor: Actor): Promise<SQL> {
  const base = isNull(D.deletedAt);
  const ids = await visibleProjectIds(actor);
  if (ids === null) return base;
  return and(base, or(ne(D.scope, "project"), ids.length ? inArray(D.projectId, ids) : sql`false`))!;
}

async function canEditScope(actor: Actor, scope: DocScope, departmentId: number | null, projectId: number | null) {
  if (projectScopedBlocksNonProject(actor.apiKeyScope, scope)) return false;
  if (scope === "project") {
    if (projectId == null || !isProjectAllowedByScope(projectId, actor.apiKeyScope)) return false;
    const [p] = await db.select({ status: schema.projects.status }).from(schema.projects).where(eq(schema.projects.id, projectId));
    if (p?.status !== "active") return false;
  }
  if (isAdmin(actor)) return true;
  if (scope === "org") return true;
  if (scope === "department") {
    if (departmentId == null) return false;
    const [dept] = await db
      .select({ id: schema.departments.id, code: schema.departments.code })
      .from(schema.departments)
      .where(eq(schema.departments.id, departmentId));
    if (!dept) return false;
    if (actor.user.departmentId === departmentId) return true;
    // Engineering discipline spaces (departments with a discipline code) allow any active user to collaborate.
    return !!dept.code;
  }
  const role = await memberRole(projectId!, actor.user.id);
  return !!role && role !== "viewer";
}

async function canEditDoc(actor: Actor, doc: DocRow) {
  if (projectScopedBlocksNonProject(actor.apiKeyScope, doc.scope)) return false;
  if (doc.authorId === actor.user.id && doc.scope !== "project") return true;
  return canEditScope(actor, doc.scope, doc.departmentId, doc.projectId);
}

async function canDeleteOrMoveDoc(
  actor: Actor,
  doc: Pick<DocRow, "scope" | "departmentId" | "projectId" | "authorId">,
): Promise<boolean> {
  if (projectScopedBlocksNonProject(actor.apiKeyScope, doc.scope)) return false;
  if (doc.scope === "org") {
    return orgDeleteOrMoveAllowed(isAdmin(actor), doc.authorId, actor.user.id);
  }
  return canEditDoc(actor, doc as DocRow);
}

async function loadVisible(actor: Actor, id: number) {
  const [row] = await db.select().from(D).where(and(eq(D.id, id), await visibleWhere(actor)));
  if (!row) throw notFound("Document");
  return row;
}

function assertAiPolicy(actor: Actor, doc: Pick<DocRow, "aiPolicy">, operation: "update" | "append" | "delete" | "restore") {
  const violation = checkAiPolicyViolation(actor.viaApiKey, doc.aiPolicy, operation);
  if (violation) throw forbidden(violation);
}

const listColumns = {
  id: D.id,
  parentId: D.parentId,
  scope: D.scope,
  departmentId: D.departmentId,
  projectId: D.projectId,
  title: D.title,
  docNo: D.docNo,
  docType: D.docType,
  discipline: D.discipline,
  revision: D.revision,
  docStatus: D.docStatus,
  supersededByDocId: D.supersededByDocId,
  sourceParty: D.sourceParty,
  effectiveDate: D.effectiveDate,
  pinnedForAi: D.pinnedForAi,
  aiPolicy: D.aiPolicy,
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

/** Project engineering document register with linked task counts and last editor. */
export async function listProjectDocRegister(actor: Actor, projectId: number) {
  const where = [await visibleWhere(actor), eq(D.projectId, projectId), eq(D.scope, "project")];
  const rows = await db
    .select({
      doc: listColumns,
      updatedBy: { id: editor.id, username: editor.username, displayName: editor.displayName, avatarColor: editor.avatarColor },
    })
    .from(D)
    .leftJoin(editor, eq(editor.id, D.updatedById))
    .where(and(...where))
    .orderBy(asc(D.sortOrder), asc(D.id));

  if (!rows.length) return [];
  const docIds = rows.map((r) => r.doc.id);
  const counts = await db
    .select({
      docId: schema.taskDocs.docId,
      n: sql<number>`count(*)`,
    })
    .from(schema.taskDocs)
    .innerJoin(schema.tasks, eq(schema.tasks.id, schema.taskDocs.taskId))
    .where(and(inArray(schema.taskDocs.docId, docIds), isNull(schema.tasks.deletedAt)))
    .groupBy(schema.taskDocs.docId);
  const taskCountMap = new Map(counts.map((c) => [c.docId, Number(c.n)]));

  return rows.map((r) => ({
    ...r.doc,
    updatedBy: r.updatedBy,
    linkedTaskCount: taskCountMap.get(r.doc.id) ?? 0,
  }));
}

export type ProjectDocRegisterRow = Awaited<ReturnType<typeof listProjectDocRegister>>[number];

/** Discipline/department spaces and projects that can hold docs, for the knowledge-base sidebar and create dialog. */
export async function docSpaces(actor: Actor) {
  const ids = await visibleProjectIds(actor);
  const admin = isAdmin(actor);
  const [departments, projects, memberships] = await Promise.all([
    db
      .select({
        id: schema.departments.id,
        name: schema.departments.name,
        code: schema.departments.code,
        hasDocSpace: schema.departments.hasDocSpace,
        parentId: schema.departments.parentId,
      })
      .from(schema.departments)
      .orderBy(asc(schema.departments.sortOrder), asc(schema.departments.id)),
    ids && !ids.length
      ? Promise.resolve([])
      : db
          .select({ id: schema.projects.id, key: schema.projects.key, name: schema.projects.name, color: schema.projects.color, icon: schema.projects.icon, status: schema.projects.status })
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
  const projectScoped = isProjectScopedKey(actor.apiKeyScope);
  return {
    departments: departments.map((d) => ({ ...d, canCreate: !projectScoped && (admin || !!d.code || actor.user.departmentId === d.id) })),
    projects: projects.map((p) => {
      const role = roleByProject.get(p.id);
      return { ...p, canCreate: p.status === "active" && (admin || (!!role && role !== "viewer")) };
    }),
  };
}

export type DocSpaces = Awaited<ReturnType<typeof docSpaces>>;

const itemSelection = {
  doc: listColumns,
  contentText: D.contentText,
  updatedBy: { id: editor.id, username: editor.username, displayName: editor.displayName, avatarColor: editor.avatarColor },
  project: { id: schema.projects.id, key: schema.projects.key, name: schema.projects.name, color: schema.projects.color, icon: schema.projects.icon },
  department: { id: schema.departments.id, name: schema.departments.name, code: schema.departments.code },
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
  view: z.enum(["recent", "ai_context", "baselines", "drafts", "favorites", "following", "visited"]).default("recent"),
  q: z.string().trim().max(200).optional(),
  projectId: z.coerce.number().int().positive().optional(),
  docType: z.enum(DOC_TYPES).optional(),
  discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).optional(),
  docStatus: z.enum(DOC_STATUSES).optional(),
  pinnedForAi: booleanQuery,
  includeSuperseded: booleanQuery.default(false),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export async function listDocs(actor: Actor, query: z.infer<typeof listDocsQuery>) {
  const where: SQL[] = [await visibleWhere(actor)];
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    where.push(or(ilike(D.title, like), ilike(D.contentText, like), ilike(D.docNo, like), ilike(D.sourceParty, like))!);
  }
  if (query.projectId) where.push(eq(D.projectId, query.projectId));
  if (query.docType) where.push(eq(D.docType, query.docType));
  if (query.discipline) where.push(eq(D.discipline, query.discipline));
  if (query.docStatus) where.push(eq(D.docStatus, query.docStatus));
  if (query.pinnedForAi !== undefined) where.push(eq(D.pinnedForAi, query.pinnedForAi));

  if (query.view === "ai_context") {
    where.push(eq(D.pinnedForAi, true), ne(D.docStatus, "superseded"));
  } else if (query.view === "baselines") {
    where.push(eq(D.docType, "baseline"), eq(D.docStatus, "effective"));
  } else if (query.view === "drafts") {
    where.push(inArray(D.docStatus, ["draft", "review"]));
  } else if (!query.includeSuperseded && query.docStatus !== "superseded") {
    where.push(ne(D.docStatus, "superseded"));
  }

  const me = actor.user.id;
  if (query.view === "recent" || query.view === "ai_context" || query.view === "baselines" || query.view === "drafts") {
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

async function ancestors(doc: Pick<DocRow, "parentId">, executor: DbOrTx = db): Promise<{ id: number; title: string }[]> {
  if (!doc.parentId) return [];
  const rows = await executor.execute<{ id: number; title: string }>(sql`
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
      supersededBy: {
        id: supersededTarget.id,
        scope: supersededTarget.scope,
        projectId: supersededTarget.projectId,
        title: supersededTarget.title,
        docNo: supersededTarget.docNo,
        revision: supersededTarget.revision,
        deletedAt: supersededTarget.deletedAt,
      },
    })
    .from(D)
    .leftJoin(author, eq(author.id, D.authorId))
    .leftJoin(editor, eq(editor.id, D.updatedById))
    .leftJoin(schema.projects, eq(schema.projects.id, D.projectId))
    .leftJoin(schema.departments, eq(schema.departments.id, D.departmentId))
    .leftJoin(supersededTarget, eq(supersededTarget.id, D.supersededByDocId))
    .where(eq(D.id, id));
  const me = actor.user.id;
  const [children, backlinks, [fav], [follow], [followers], [revCount], path, canEdit, canDelete, visibleIds] = await Promise.all([
    db
      .select({
        id: D.id,
        title: D.title,
        docNo: D.docNo,
        docType: D.docType,
        docStatus: D.docStatus,
        revision: D.revision,
        pinnedForAi: D.pinnedForAi,
        updatedAt: D.updatedAt,
      })
      .from(D)
      .where(and(eq(D.parentId, id), isNull(D.deletedAt)))
      .orderBy(asc(D.sortOrder), asc(D.id)),
    db
      .select({
        id: D.id,
        title: D.title,
        scope: D.scope,
        projectId: D.projectId,
        docNo: D.docNo,
        docType: D.docType,
        docStatus: D.docStatus,
        revision: D.revision,
        updatedAt: D.updatedAt,
      })
      .from(DL)
      .innerJoin(D, eq(D.id, DL.fromDocId))
      .where(and(eq(DL.toDocId, id), await visibleWhere(actor)))
      .orderBy(desc(D.updatedAt), asc(D.id)),
    db.select({ x: sql`1` }).from(schema.docFavorites).where(and(eq(schema.docFavorites.docId, id), eq(schema.docFavorites.userId, me))),
    db.select({ x: sql`1` }).from(schema.docFollows).where(and(eq(schema.docFollows.docId, id), eq(schema.docFollows.userId, me))),
    db.select({ n: sql<number>`count(*)` }).from(schema.docFollows).where(eq(schema.docFollows.docId, id)),
    db.select({ n: sql<number>`count(*)` }).from(DR).where(eq(DR.docId, id)),
    ancestors(r.doc),
    canEditDoc(actor, r.doc),
    canDeleteOrMoveDoc(actor, r.doc),
    visibleProjectIds(actor),
  ]);
  const supersededVisible =
    r.supersededBy?.id &&
    !r.supersededBy.deletedAt &&
    (r.supersededBy.scope !== "project" ||
      visibleIds === null ||
      (r.supersededBy.projectId != null && visibleIds.includes(r.supersededBy.projectId)));
  const supersededBy = supersededVisible
    ? { id: r.supersededBy!.id, title: r.supersededBy!.title, docNo: r.supersededBy!.docNo, revision: r.supersededBy!.revision }
    : null;
  return {
    id: r.doc.id,
    title: r.doc.title,
    scope: r.doc.scope,
    parentId: r.doc.parentId,
    departmentId: r.doc.departmentId,
    projectId: r.doc.projectId,
    docNo: r.doc.docNo,
    docType: r.doc.docType,
    discipline: r.doc.discipline,
    revision: r.doc.revision,
    docStatus: r.doc.docStatus,
    supersededByDocId: r.doc.supersededByDocId,
    supersededBy,
    sourceParty: r.doc.sourceParty,
    effectiveDate: r.doc.effectiveDate,
    pinnedForAi: r.doc.pinnedForAi,
    aiPolicy: r.doc.aiPolicy,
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
    backlinks,
    isFavorite: !!fav,
    isFollowing: !!follow,
    followerCount: Number(followers?.n ?? 0),
    revisionCount: Number(revCount?.n ?? 0),
    canEdit,
    canDelete,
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
  docNo: z.string().trim().max(80).nullish(),
  docType: z.enum(DOC_TYPES).nullish(),
  discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullish(),
  revision: z.string().trim().max(24).nullish(),
  docStatus: z.enum(DOC_STATUSES).default("effective"),
  supersededByDocId: z.number().int().positive().nullish(),
  sourceParty: z.string().trim().max(120).nullish(),
  effectiveDate: isoDateStr.nullish(),
  pinnedForAi: z.boolean().default(false),
  aiPolicy: z.enum(DOC_AI_POLICIES).default("editable"),
  content: tiptapDoc.nullish(),
  markdown: z.string().max(100_000).nullish(),
});

export async function createDoc(actor: Actor, input: z.infer<typeof createDocInput>) {
  let { scope } = input;
  let departmentId = input.departmentId ?? null;
  let projectId = input.projectId ?? null;
  if (input.parentId) {
    const parent = await loadVisible(actor, input.parentId);
    ({ scope, departmentId, projectId } = parent);
    if (scope === "project" && projectId != null) await assertCanEditContent(actor, projectId);
    if (!(await canEditDoc(actor, parent))) throw forbidden("You cannot add pages here");
  } else {
    if (scope === "department" && !departmentId) throw new ApiError("validation_failed", "departmentId is required", [{ path: "departmentId" }]);
    if (scope === "project" && !projectId) throw new ApiError("validation_failed", "projectId is required", [{ path: "projectId" }]);
    if (scope !== "department") departmentId = null;
    if (scope !== "project") projectId = null;
    if (scope === "project" && projectId != null) await assertCanEditContent(actor, projectId);
    if (!(await canEditScope(actor, scope, departmentId, projectId))) throw forbidden("You cannot create documents in this space");
  }
  if (input.supersededByDocId) {
    await loadVisible(actor, input.supersededByDocId);
  }
  let discipline = input.discipline ?? null;
  if (discipline) {
    await assertValidDisciplineCode(discipline, { requireActive: true });
  } else if (scope === "department" && departmentId) {
    const [dept] = await db.select({ code: schema.departments.code }).from(schema.departments).where(eq(schema.departments.id, departmentId));
    if (dept?.code) {
      discipline = dept.code;
    }
  }
  const resolvedContent =
    input.content !== undefined
      ? coerceTiptapContent({ content: input.content })
      : input.markdown !== undefined
        ? coerceTiptapContent({ markdown: input.markdown })
        : null;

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
        docNo: input.docNo || null,
        docType: input.docType ?? null,
        discipline,
        revision: input.revision || null,
        docStatus: input.docStatus ?? "effective",
        supersededByDocId: input.supersededByDocId ?? null,
        sourceParty: input.sourceParty || null,
        effectiveDate: input.effectiveDate || null,
        pinnedForAi: input.pinnedForAi ?? false,
        aiPolicy: input.aiPolicy ?? "editable",
        content: resolvedContent ?? null,
        contentText: resolvedContent ? tiptapText(resolvedContent) : null,
        authorId: actor.user.id,
        updatedById: actor.user.id,
        sortOrder: Number(max) + 1,
      })
      .returning({ id: D.id });
    await syncDocLinks(tx, row.id, resolvedContent ?? null, resolvedContent ? tiptapText(resolvedContent) : null);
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
  docNo: z.string().trim().max(80).nullable().optional(),
  docType: z.enum(DOC_TYPES).nullable().optional(),
  discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullable().optional(),
  revision: z.string().trim().max(24).nullable().optional(),
  docStatus: z.enum(DOC_STATUSES).optional(),
  supersededByDocId: z.number().int().positive().nullable().optional(),
  sourceParty: z.string().trim().max(120).nullable().optional(),
  effectiveDate: isoDateStr.nullable().optional(),
  pinnedForAi: z.boolean().optional(),
  aiPolicy: z.enum(DOC_AI_POLICIES).optional(),
  changeNote: z.string().trim().max(300).optional(),
});

/** Repeated saves by the same person within this window collapse into one activity entry and one notification. */
const EDIT_SESSION_MS = 10 * 60_000;

async function saveRevisionSnapshot(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  actor: Actor,
  before: DocRow,
  changeNote?: string | null,
) {
  const [{ maxVer }] = await tx
    .select({ maxVer: sql<number>`coalesce(max(${DR.versionNo}), 0)` })
    .from(DR)
    .where(eq(DR.docId, before.id));
  await tx.insert(DR).values({
    docId: before.id,
    versionNo: Number(maxVer) + 1,
    title: before.title,
    content: before.content,
    contentText: before.contentText,
    revision: before.revision,
    docStatus: before.docStatus,
    changeNote: changeNote?.trim() || null,
    authorId: actor.user.id,
    viaAgent: actor.viaApiKey,
  });
}

function timestampsMatch(actual: Date, expectedIso: string) {
  const expectedMs = Date.parse(expectedIso);
  if (!Number.isFinite(expectedMs)) return false;
  return Math.abs(actual.getTime() - expectedMs) < 1;
}

export async function updateDoc(actor: Actor, id: number, input: z.infer<typeof updateDocInput>) {
  const before = await loadVisible(actor, id);
  if (before.scope === "project" && before.projectId != null) {
    await assertCanEditContent(actor, before.projectId);
  }
  if (!(await canEditDoc(actor, before))) throw forbidden("You cannot edit this document");
  assertAiPolicy(actor, before, "update");
  if (input.expectedUpdatedAt && !timestampsMatch(before.updatedAt, input.expectedUpdatedAt)) {
    throw new ApiError("conflict", "This document has changed. Reload it and try again.");
  }
  const patch: Partial<typeof D.$inferInsert> = { updatedById: actor.user.id };
  if (input.title !== undefined) patch.title = input.title;
  if (input.content !== undefined) {
    const sanitized = coerceTiptapContent({ content: input.content });
    patch.content = sanitized ?? null;
    patch.contentText = sanitized ? tiptapText(sanitized) : null;
  }
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
  if (input.docNo !== undefined) patch.docNo = input.docNo || null;
  if (input.docType !== undefined) patch.docType = input.docType;
  if (input.discipline !== undefined) {
    if (input.discipline !== null && input.discipline !== before.discipline) {
      await assertValidDisciplineCode(input.discipline, { requireActive: true });
    }
    patch.discipline = input.discipline;
  }
  if (input.revision !== undefined) patch.revision = input.revision || null;
  if (input.docStatus !== undefined) patch.docStatus = input.docStatus;
  if (input.sourceParty !== undefined) patch.sourceParty = input.sourceParty || null;
  if (input.effectiveDate !== undefined) patch.effectiveDate = input.effectiveDate || null;
  if (input.pinnedForAi !== undefined) patch.pinnedForAi = input.pinnedForAi;
  if (input.aiPolicy !== undefined) patch.aiPolicy = input.aiPolicy;
  if (input.supersededByDocId !== undefined) {
    if (input.supersededByDocId === id) {
      throw new ApiError("bad_request", "A document cannot be superseded by itself");
    }
    if (input.supersededByDocId !== null) {
      await loadVisible(actor, input.supersededByDocId);
    }
    patch.supersededByDocId = input.supersededByDocId;
  }
  if (input.parentId !== undefined && input.parentId !== before.parentId) {
    if (!(await canDeleteOrMoveDoc(actor, before))) {
      throw forbidden("Only the document author or an administrator can move organization documents");
    }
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

  await db.transaction(async (tx) => {
    if (input.parentId) {
      const [lo, hi] = id < input.parentId ? [id, input.parentId] : [input.parentId, id];
      await tx.execute(sql`select id from docs where id in (${lo}, ${hi}) and deleted_at is null order by id for update`);
    }
    const [locked] = await tx
      .select()
      .from(D)
      .where(and(eq(D.id, id), isNull(D.deletedAt)))
      .for("update");
    if (!locked) throw notFound("Document");
    if (!(await canEditDoc(actor, locked))) throw forbidden("You cannot edit this document");
    assertAiPolicy(actor, locked, "update");
    if (input.expectedUpdatedAt && !timestampsMatch(locked.updatedAt, input.expectedUpdatedAt)) {
      throw new ApiError("conflict", "This document has changed. Reload it and try again.");
    }
    if (input.parentId !== undefined && input.parentId !== locked.parentId) {
      if (!(await canDeleteOrMoveDoc(actor, locked))) {
        throw forbidden("Only the document author or an administrator can move organization documents");
      }
      if (input.parentId) {
        const [parent] = await tx
          .select()
          .from(D)
          .where(and(eq(D.id, input.parentId), await visibleWhere(actor)));
        if (!parent) throw notFound("Document");
        if (parent.scope !== locked.scope || parent.projectId !== locked.projectId || parent.departmentId !== locked.departmentId) {
          throw new ApiError("bad_request", "A page can only move within its own space");
        }
        const chain = [parent.id, ...(await ancestors(parent, tx)).map((a) => a.id)];
        if (chain.includes(id)) throw new ApiError("bad_request", "A page cannot be moved under itself");
      }
      patch.parentId = input.parentId;
    }

    const changes: FieldChange[] = [];
    if (patch.title !== undefined && patch.title !== locked.title) changes.push({ field: "title", from: locked.title, to: patch.title });
    if (patch.content !== undefined) changes.push({ field: "content", from: null, to: null });
    if (patch.docNo !== undefined && patch.docNo !== locked.docNo) changes.push({ field: "docNo", from: locked.docNo, to: patch.docNo });
    if (patch.docType !== undefined && patch.docType !== locked.docType) changes.push({ field: "docType", from: locked.docType, to: patch.docType });
    if (patch.discipline !== undefined && patch.discipline !== locked.discipline) changes.push({ field: "discipline", from: locked.discipline, to: patch.discipline });
    if (patch.revision !== undefined && patch.revision !== locked.revision) changes.push({ field: "revision", from: locked.revision, to: patch.revision });
    if (patch.docStatus !== undefined && patch.docStatus !== locked.docStatus) changes.push({ field: "docStatus", from: locked.docStatus, to: patch.docStatus });
    if (patch.pinnedForAi !== undefined && patch.pinnedForAi !== locked.pinnedForAi) changes.push({ field: "pinnedForAi", from: locked.pinnedForAi, to: patch.pinnedForAi });
    if (patch.aiPolicy !== undefined && patch.aiPolicy !== locked.aiPolicy) changes.push({ field: "aiPolicy", from: locked.aiPolicy, to: patch.aiPolicy });
    const shouldSnapshot = shouldSnapshotDoc(patch, locked);
    const updated = await tx
      .update(D)
      .set(patch)
      .where(eq(D.id, id))
      .returning({ id: D.id });
    if (!updated.length) throw new ApiError("conflict", "This document has changed. Reload it and try again.");
    if (patch.content !== undefined) {
      await syncDocLinks(tx, id, patch.content as Record<string, unknown> | null, (patch.contentText as string | null) ?? null);
    }
    if (shouldSnapshot) {
      await saveRevisionSnapshot(tx, actor, locked, input.changeNote ?? null);
    }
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
    if (recent && !shouldSnapshot) return;
    const title = patch.title ?? before.title;
    await logChange(tx, actor, { entityType: "doc", entityId: id, projectId: before.projectId, action: "updated", changes, meta: { title } });
    const followers = await tx.select({ id: schema.docFollows.userId }).from(schema.docFollows).where(eq(schema.docFollows.docId, id));
    await notify(tx, actor, { userIds: followers.map((f) => f.id), type: "doc_updated", entityType: "doc", entityId: id, data: { docId: id, title } });
  });
  return loadDoc(actor, id);
}

export const appendDocInput = z
  .object({
    content: tiptapDoc.optional(),
    markdown: z.string().trim().min(1).max(100_000).optional(),
    contentText: z.string().trim().min(1).max(100_000).optional(),
    heading: z.string().trim().max(200).optional(),
    separator: z.boolean().default(true),
    expectedUpdatedAt: z.iso.datetime().optional(),
    changeNote: z.string().trim().max(300).optional(),
  })
  .refine((v) => v.content !== undefined || v.markdown !== undefined || v.contentText !== undefined, {
    message: "Provide markdown, content, or contentText to append",
  });

export async function appendDoc(actor: Actor, id: number, input: z.infer<typeof appendDocInput>) {
  const incoming = coerceTiptapContent(input);
  if (!incoming || !incoming.content?.length) {
    throw new ApiError("validation_failed", "Appended content cannot be empty");
  }

  await db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(D)
      .where(and(eq(D.id, id), isNull(D.deletedAt)))
      .for("update");
    if (!before) throw notFound("Document");
    const visIds = await visibleProjectIds(actor);
    if (before.scope === "project" && (before.projectId == null || (visIds !== null && !visIds.includes(before.projectId)))) {
      throw notFound("Document");
    }
    if (before.scope === "project" && before.projectId != null) {
      await assertCanEditContent(actor, before.projectId);
    }
    if (!(await canEditDoc(actor, before))) throw forbidden("You cannot edit this document");
    assertAiPolicy(actor, before, "append");
    if (input.expectedUpdatedAt && !timestampsMatch(before.updatedAt, input.expectedUpdatedAt)) {
      throw new ApiError("conflict", "This document has changed. Reload it and try again.");
    }
    const merged = appendTiptapNodes(
      before.content as { type?: string; content?: Record<string, unknown>[] } | null,
      incoming.content,
      { heading: input.heading, separator: input.separator },
    );
    const mergedText = tiptapText(merged);

    const updated = await tx
      .update(D)
      .set({
        content: merged,
        contentText: mergedText,
        updatedById: actor.user.id,
      })
      .where(eq(D.id, id))
      .returning({ id: D.id });
    if (!updated.length) throw new ApiError("conflict", "This document has changed. Reload it and try again.");
    await syncDocLinks(tx, id, merged, mergedText);
    await saveRevisionSnapshot(tx, actor, before, input.changeNote ?? (actor.viaApiKey ? "AI append snapshot" : "Append snapshot"));
    await logChange(tx, actor, {
      entityType: "doc",
      entityId: id,
      projectId: before.projectId,
      action: "updated",
      changes: [{ field: "content", from: null, to: null }],
      meta: { title: before.title, mode: "append" },
    });
    const followers = await tx.select({ id: schema.docFollows.userId }).from(schema.docFollows).where(eq(schema.docFollows.docId, id));
    await notify(tx, actor, { userIds: followers.map((f) => f.id), type: "doc_updated", entityType: "doc", entityId: id, data: { docId: id, title: before.title } });
  });
  return loadDoc(actor, id);
}

export async function listDocRevisions(actor: Actor, docId: number) {
  await loadVisible(actor, docId);
  const rows = await db
    .select({
      id: DR.id,
      docId: DR.docId,
      versionNo: DR.versionNo,
      title: DR.title,
      contentText: DR.contentText,
      revision: DR.revision,
      docStatus: DR.docStatus,
      changeNote: DR.changeNote,
      viaAgent: DR.viaAgent,
      createdAt: DR.createdAt,
      author: { id: revAuthor.id, username: revAuthor.username, displayName: revAuthor.displayName, avatarColor: revAuthor.avatarColor },
    })
    .from(DR)
    .leftJoin(revAuthor, eq(revAuthor.id, DR.authorId))
    .where(eq(DR.docId, docId))
    .orderBy(desc(DR.versionNo))
    .limit(50);
  return rows.map((r) => ({
    id: r.id,
    docId: r.docId,
    versionNo: r.versionNo,
    title: r.title,
    excerpt: excerpt(r.contentText, 120),
    revision: r.revision,
    docStatus: r.docStatus,
    changeNote: r.changeNote,
    viaAgent: r.viaAgent,
    createdAt: r.createdAt,
    author: r.author,
  }));
}

export type DocRevisionSummary = Awaited<ReturnType<typeof listDocRevisions>>[number];

export async function getDocRevision(actor: Actor, docId: number, revisionId: number) {
  await loadVisible(actor, docId);
  const [row] = await db
    .select({
      rev: DR,
      author: { id: revAuthor.id, username: revAuthor.username, displayName: revAuthor.displayName, avatarColor: revAuthor.avatarColor },
    })
    .from(DR)
    .leftJoin(revAuthor, eq(revAuthor.id, DR.authorId))
    .where(and(eq(DR.id, revisionId), eq(DR.docId, docId)));
  if (!row) throw notFound("Document revision");
  return {
    id: row.rev.id,
    docId: row.rev.docId,
    versionNo: row.rev.versionNo,
    title: row.rev.title,
    content: row.rev.content as Record<string, unknown> | null,
    contentText: row.rev.contentText,
    markdown: row.rev.content ? tiptapToMarkdown(row.rev.content) : (row.rev.contentText ?? ""),
    revision: row.rev.revision,
    docStatus: row.rev.docStatus,
    changeNote: row.rev.changeNote,
    viaAgent: row.rev.viaAgent,
    createdAt: row.rev.createdAt,
    author: row.author,
  };
}

export async function restoreDocRevision(actor: Actor, docId: number, revisionId: number) {
  const before = await loadVisible(actor, docId);
  if (before.scope === "project" && before.projectId != null) {
    await assertCanEditContent(actor, before.projectId);
  }
  if (!(await canEditDoc(actor, before))) throw forbidden("You cannot edit this document");
  assertAiPolicy(actor, before, "restore");
  const [target] = await db.select().from(DR).where(and(eq(DR.id, revisionId), eq(DR.docId, docId)));
  if (!target) throw notFound("Document revision");

  await db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(D)
      .where(and(eq(D.id, docId), isNull(D.deletedAt)))
      .for("update");
    if (!locked) throw notFound("Document");
    if (locked.scope === "project" && locked.projectId != null) {
      await assertCanEditContent(actor, locked.projectId);
    }
    if (!(await canEditDoc(actor, locked))) throw forbidden("You cannot edit this document");
    assertAiPolicy(actor, locked, "restore");
    await saveRevisionSnapshot(tx, actor, locked, `Auto-backup before restoring v${target.versionNo}`);
    await tx
      .update(D)
      .set({
        title: target.title,
        content: target.content,
        contentText: target.contentText,
        updatedById: actor.user.id,
      })
      .where(eq(D.id, docId));
    await syncDocLinks(tx, docId, (target.content as Record<string, unknown> | null) ?? null, target.contentText);
    await logChange(tx, actor, {
      entityType: "doc",
      entityId: docId,
      projectId: before.projectId,
      action: "updated",
      changes: [{ field: "content", from: null, to: null }],
      meta: { title: target.title, restoredVersion: target.versionNo },
    });
  });
  return loadDoc(actor, docId);
}

export async function initProjectDocSkeleton(actor: Actor, projectRef: string | number) {
  const project = await getProject(actor, projectRef);
  await assertCanEditContent(actor, project.id);
  if (!(await canEditScope(actor, "project", null, project.id))) {
    throw forbidden("You cannot create documents in this project");
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from projects where id = ${project.id} for update`);
    const existing = await tx
      .select({ id: D.id, parentId: D.parentId, title: D.title, docType: D.docType, pinnedForAi: D.pinnedForAi })
      .from(D)
      .where(and(eq(D.projectId, project.id), eq(D.scope, "project"), isNull(D.deletedAt)));

    const rootByTitle = new Map(existing.filter((d) => !d.parentId).map((d) => [d.title.trim(), d]));
    let created = 0;
    let skipped = 0;
    const folderIds: Record<string, number> = {};

    for (const folder of PROJECT_DOC_SKELETON) {
      const found = rootByTitle.get(folder.title);
      if (found) {
        folderIds[folder.title] = found.id;
        skipped++;
        continue;
      }
      const content = markdownToTiptap(folder.summaryMarkdown);
      const [row] = await tx
        .insert(D)
        .values({
          title: folder.title,
          scope: "project",
          projectId: project.id,
          docType: folder.docType,
          docStatus: folder.docStatus,
          aiPolicy: folder.aiPolicy,
          content,
          contentText: tiptapText(content),
          authorId: actor.user.id,
          updatedById: actor.user.id,
          sortOrder: folder.sortOrder,
        })
        .returning({ id: D.id });
      await tx.insert(schema.docFollows).values({ userId: actor.user.id, docId: row.id }).onConflictDoNothing();
      await logChange(tx, actor, { entityType: "doc", entityId: row.id, projectId: project.id, action: "created", meta: { title: folder.title } });
      folderIds[folder.title] = row.id;
      created++;
    }

    const briefFolderId = folderIds["00-项目背景与接口"];
    let briefDocId: number | null = null;
    if (briefFolderId) {
      const existingBrief = existing.find(
        (d) =>
          (d.parentId === briefFolderId && d.title.trim() === "项目背景卡") ||
          (d.docType === "brief" && d.pinnedForAi),
      );
      if (existingBrief) {
        briefDocId = existingBrief.id;
        skipped++;
      } else {
        const md = buildProjectBriefMarkdown(project);
        const content = markdownToTiptap(md);
        const [briefRow] = await tx
          .insert(D)
          .values({
            title: "项目背景卡",
            scope: "project",
            projectId: project.id,
            parentId: briefFolderId,
            docNo: `${project.key}-BRIEF-001`,
            docType: "brief",
            discipline: "general",
            revision: "Rev 0",
            docStatus: "effective",
            pinnedForAi: true,
            aiPolicy: "append_only",
            content,
            contentText: tiptapText(content),
            authorId: actor.user.id,
            updatedById: actor.user.id,
            sortOrder: 1,
          })
          .returning({ id: D.id });
        await syncDocLinks(tx, briefRow.id, content, tiptapText(content));
        await tx.insert(schema.docFollows).values({ userId: actor.user.id, docId: briefRow.id }).onConflictDoNothing();
        await logChange(tx, actor, { entityType: "doc", entityId: briefRow.id, projectId: project.id, action: "created", meta: { title: "项目背景卡" } });
        briefDocId = briefRow.id;
        created++;
      }
    }

    let schemaDocId: number | null = null;
    if (briefFolderId) {
      const existingSchema = existing.find(
        (d) =>
          (d.parentId === briefFolderId && d.title.trim() === "知识库巡检规则") ||
          d.title.trim() === `${project.key} · ${project.name} 知识库巡检规则`,
      );
      if (existingSchema) {
        schemaDocId = existingSchema.id;
        skipped++;
      } else {
        const md = buildWikiSchemaMarkdown(project);
        const content = markdownToTiptap(md);
        const text = tiptapText(content);
        const [schemaRow] = await tx
          .insert(D)
          .values({
            title: "知识库巡检规则",
            scope: "project",
            projectId: project.id,
            parentId: briefFolderId,
            docNo: `${project.key}-SCHEMA-001`,
            docType: "baseline",
            discipline: "general",
            revision: "Rev 0",
            docStatus: "effective",
            pinnedForAi: false,
            aiPolicy: "read_only",
            content,
            contentText: text,
            authorId: actor.user.id,
            updatedById: actor.user.id,
            sortOrder: 3,
          })
          .returning({ id: D.id });
        await syncDocLinks(tx, schemaRow.id, content, text);
        await tx.insert(schema.docFollows).values({ userId: actor.user.id, docId: schemaRow.id }).onConflictDoNothing();
        await logChange(tx, actor, { entityType: "doc", entityId: schemaRow.id, projectId: project.id, action: "created", meta: { title: "知识库巡检规则" } });
        schemaDocId = schemaRow.id;
        created++;
      }
    }

    const archiveFolderId = folderIds["04-会议纪要（MOM）与历史归档"];
    let logDocId: number | null = null;
    if (archiveFolderId) {
      const existingLog = existing.find((d) => d.title.trim() === "知识库维护与巡检日志");
      if (existingLog) {
        logDocId = existingLog.id;
        skipped++;
      } else {
        const md = buildWikiLogMarkdown(project);
        const content = markdownToTiptap(md);
        const text = tiptapText(content);
        const [logRow] = await tx
          .insert(D)
          .values({
            title: "知识库维护与巡检日志",
            scope: "project",
            projectId: project.id,
            parentId: archiveFolderId,
            docNo: `${project.key}-LOG-001`,
            docType: "archive",
            discipline: "general",
            revision: "Rev 0",
            docStatus: "effective",
            pinnedForAi: false,
            aiPolicy: "append_only",
            content,
            contentText: text,
            authorId: actor.user.id,
            updatedById: actor.user.id,
            sortOrder: 1,
          })
          .returning({ id: D.id });
        await syncDocLinks(tx, logRow.id, content, text);
        await tx.insert(schema.docFollows).values({ userId: actor.user.id, docId: logRow.id }).onConflictDoNothing();
        await logChange(tx, actor, { entityType: "doc", entityId: logRow.id, projectId: project.id, action: "created", meta: { title: "知识库维护与巡检日志" } });
        logDocId = logRow.id;
        created++;
      }
    }

    let indexDocId: number | null = null;
    if (briefFolderId) {
      const existingIndex = existing.find((d) => d.parentId === briefFolderId && d.title.trim() === "知识库总索引");
      if (existingIndex) {
        indexDocId = existingIndex.id;
        skipped++;
      } else {
        const md = buildWikiIndexMarkdown(project, { briefDocId, schemaDocId, logDocId });
        const content = markdownToTiptap(md);
        const text = tiptapText(content);
        const [indexRow] = await tx
          .insert(D)
          .values({
            title: "知识库总索引",
            scope: "project",
            projectId: project.id,
            parentId: briefFolderId,
            docNo: `${project.key}-INDEX-001`,
            docType: "brief",
            discipline: "general",
            revision: "Rev 0",
            docStatus: "effective",
            pinnedForAi: true,
            aiPolicy: "editable",
            content,
            contentText: text,
            authorId: actor.user.id,
            updatedById: actor.user.id,
            sortOrder: 2,
          })
          .returning({ id: D.id });
        await syncDocLinks(tx, indexRow.id, content, text);
        await tx.insert(schema.docFollows).values({ userId: actor.user.id, docId: indexRow.id }).onConflictDoNothing();
        await logChange(tx, actor, { entityType: "doc", entityId: indexRow.id, projectId: project.id, action: "created", meta: { title: "知识库总索引" } });
        indexDocId = indexRow.id;
        created++;
      }
    }

    return { projectId: project.id, projectKey: project.key, created, skipped, folderIds, briefDocId, indexDocId, schemaDocId, logDocId };
  });
}

export async function getProjectContext(actor: Actor, projectRef: string | number, opts?: { includeDocBody?: boolean }) {
  const project = await getProject(actor, projectRef);
  const includeBody = opts?.includeDocBody !== false;
  const rows = await db
    .select({
      id: D.id,
      parentId: D.parentId,
      title: D.title,
      docNo: D.docNo,
      docType: D.docType,
      discipline: D.discipline,
      revision: D.revision,
      docStatus: D.docStatus,
      sourceParty: D.sourceParty,
      effectiveDate: D.effectiveDate,
      pinnedForAi: D.pinnedForAi,
      aiPolicy: D.aiPolicy,
      content: D.content,
      contentText: D.contentText,
      updatedAt: D.updatedAt,
    })
    .from(D)
    .where(and(eq(D.projectId, project.id), eq(D.scope, "project"), isNull(D.deletedAt), ne(D.docStatus, "superseded")))
    .orderBy(desc(D.pinnedForAi), asc(D.sortOrder), desc(D.updatedAt));

  const pinnedDocs = rows
    .filter((d) => d.pinnedForAi)
    .map((d) => ({
      id: d.id,
      docNo: d.docNo,
      title: d.title,
      docType: d.docType,
      discipline: d.discipline,
      revision: d.revision,
      docStatus: d.docStatus,
      sourceParty: d.sourceParty,
      effectiveDate: d.effectiveDate,
      aiPolicy: d.aiPolicy,
      updatedAt: d.updatedAt,
      ...(includeBody ? { markdown: d.content ? tiptapToMarkdown(d.content) : (d.contentText ?? "") } : { excerpt: excerpt(d.contentText, 240) }),
    }));

  const activeBaselines = rows
    .filter((d) => d.docType === "baseline" && d.docStatus === "effective")
    .map((d) => ({
      id: d.id,
      docNo: d.docNo,
      title: d.title,
      discipline: d.discipline,
      revision: d.revision,
      sourceParty: d.sourceParty,
      effectiveDate: d.effectiveDate,
      aiPolicy: d.aiPolicy,
      updatedAt: d.updatedAt,
      excerpt: excerpt(d.contentText, 200),
    }));

  const recentDocs = [...rows]
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .slice(0, 12)
    .map((d) => ({
      id: d.id,
      docNo: d.docNo,
      title: d.title,
      docType: d.docType,
      discipline: d.discipline,
      revision: d.revision,
      docStatus: d.docStatus,
      pinnedForAi: d.pinnedForAi,
      aiPolicy: d.aiPolicy,
      updatedAt: d.updatedAt,
    }));

  return {
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      description: project.description,
      status: project.status,
      owner: project.owner ? `${project.owner.displayName} (@${project.owner.username})` : null,
      startDate: project.startDate,
      endDate: project.endDate,
      stats: project.stats,
    },
    pinnedDocs,
    activeBaselines,
    recentDocs,
  };
}

export const distillTaskDocInput = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("create"),
    title: z.string().trim().min(1).max(300).optional(),
    parentId: z.number().int().positive().nullish(),
    docNo: z.string().trim().max(80).nullish(),
    docType: z.enum(DOC_TYPES).default("archive"),
    discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullish(),
    revision: z.string().trim().max(24).nullish(),
    docStatus: z.enum(DOC_STATUSES).default("effective"),
    sourceParty: z.string().trim().max(120).nullish(),
    pinnedForAi: z.boolean().default(false),
    aiPolicy: z.enum(DOC_AI_POLICIES).default("append_only"),
    markdown: z.string().trim().min(1).max(100_000).optional(),
  }),
  z.object({
    mode: z.literal("append"),
    docId: z.number().int().positive(),
    heading: z.string().trim().max(200).optional(),
    markdown: z.string().trim().min(1).max(100_000).optional(),
  }),
]);

export async function distillTaskToDoc(actor: Actor, taskRef: string | number, input: z.infer<typeof distillTaskDocInput>) {
  const [{ getTask }, { listTaskFollowUps }, { listTaskClosures }, { listAttachments }, { linkTaskDoc }] = await Promise.all([
    import("./tasks"),
    import("./follow-ups"),
    import("./closures"),
    import("./attachments"),
    import("./task-docs"),
  ]);
  const task = await getTask(actor, taskRef);
  await assertCanEditContent(actor, task.project.id);
  if (!(await canEditScope(actor, "project", null, task.project.id))) {
    throw forbidden("You cannot write docs in this project");
  }

  let markdown = input.markdown;
  if (!markdown) {
    const [followUps, closures, attachments] = await Promise.all([
      listTaskFollowUps(actor, task.id),
      listTaskClosures(actor, task.id),
      listAttachments(actor, task.id),
    ]);
    markdown = buildTaskDistillMarkdown({
      key: task.key,
      title: task.title,
      statusName: task.status.name,
      typeName: task.type?.name ?? null,
      assigneeName: task.assignee?.displayName ?? null,
      reviewerName: task.reviewer?.displayName ?? null,
      dueDate: task.dueDate,
      waitingOn: task.waitingOn,
      nextAction: task.nextAction,
      descriptionText: htmlText(task.description),
      followUps: followUps.map((f) => ({
        summary: f.summary,
        detail: f.detail,
        createdAt: new Date(f.createdAt).toISOString(),
        authorName: f.author?.displayName ?? null,
      })),
      closures: closures.map((c) => ({
        category: c.category,
        result: c.result,
        createdAt: new Date(c.createdAt).toISOString(),
        actorName: c.actor?.displayName ?? null,
      })),
      attachments: attachments.map((a) => ({ filename: a.filename })),
      includeTitleHeading: input.mode !== "append",
    });
  }

  if (input.mode === "append") {
    const targetDoc = await loadVisible(actor, input.docId);
    if (targetDoc.scope !== "project" || targetDoc.projectId !== task.project.id) {
      throw new ApiError("bad_request", "Target document must belong to the same project as the task");
    }
    const updated = await appendDoc(actor, input.docId, {
      markdown,
      heading: input.heading?.trim() || `${task.key} ${task.title}`,
      separator: true,
      changeNote: `Distilled from ${task.key}`,
    });
    await linkTaskDoc(actor, task.id, updated.id);
    return { mode: "append" as const, docId: updated.id, title: updated.title, url: `/docs/${updated.id}` };
  }

  let parentId = input.parentId ?? null;
  if (parentId) {
    const parentDoc = await loadVisible(actor, parentId);
    if (parentDoc.scope !== "project" || parentDoc.projectId !== task.project.id) {
      throw new ApiError("bad_request", "Parent folder must belong to the same project as the task");
    }
  } else {
    const folderTitle = recommendedFolderTitleForDocType(input.docType);
    const [folder] = await db
      .select({ id: D.id })
      .from(D)
      .where(and(eq(D.projectId, task.project.id), eq(D.scope, "project"), isNull(D.parentId), isNull(D.deletedAt), eq(D.title, folderTitle)))
      .limit(1);
    if (folder) parentId = folder.id;
  }

  const created = await createDoc(actor, {
    title: input.title ?? `[${task.key}] ${task.title}`,
    scope: "project",
    projectId: task.project.id,
    parentId,
    docNo: input.docNo ?? task.key,
    docType: input.docType,
    discipline: input.discipline ?? null,
    revision: input.revision ?? "Rev 0",
    docStatus: input.docStatus,
    sourceParty: input.sourceParty ?? null,
    pinnedForAi: input.pinnedForAi,
    aiPolicy: input.aiPolicy,
    markdown,
  });
  await linkTaskDoc(actor, task.id, created.id);
  return { mode: "create" as const, docId: created.id, title: created.title, url: `/docs/${created.id}` };
}

export async function deleteDoc(actor: Actor, id: number) {
  return db.transaction(async (tx) => {
    const subtreeRows = await tx.execute<{ id: number }>(sql`
      with recursive subtree(id, depth, visited) as (
        select d.id, 1, array[d.id]
        from ${D} d
        where d.id = ${id} and d.deleted_at is null
        union all
        select c.id, s.depth + 1, s.visited || c.id
        from ${D} c
        join subtree s on c.parent_id = s.id
        where c.deleted_at is null
          and s.depth < 50
          and not (c.id = any(s.visited))
      )
      select id from subtree
    `);
    const candidateIds = subtreeRows.map((r) => Number(r.id)).filter((v) => Number.isInteger(v) && v > 0);
    if (!candidateIds.length) throw notFound("Document");

    const nodes = await tx
      .select()
      .from(D)
      .where(and(inArray(D.id, candidateIds), isNull(D.deletedAt)))
      .for("update");
    const doc = nodes.find((n) => n.id === id);
    if (!doc) throw notFound("Document");

    const visIds = await visibleProjectIds(actor);
    if (doc.scope === "project" && (doc.projectId == null || (visIds !== null && !visIds.includes(doc.projectId)))) {
      throw notFound("Document");
    }
    if (doc.scope === "project" && doc.projectId != null) {
      await assertCanEditContent(actor, doc.projectId);
    }

    for (const node of nodes) {
      assertAiPolicy(actor, node, "delete");
      if (!(await canDeleteOrMoveDoc(actor, node))) {
        throw forbidden("You cannot delete this document or one of its child pages");
      }
    }

    const ids = nodes.map((n) => n.id);
    await tx.update(D).set({ deletedAt: new Date() }).where(inArray(D.id, ids));
    await logChange(tx, actor, { entityType: "doc", entityId: id, projectId: doc.projectId, action: "deleted", meta: { title: doc.title, count: ids.length } });
    return { deleted: ids.length };
  });
}

export async function setDocFlag(actor: Actor, id: number, flag: "favorite" | "follow", on: boolean) {
  const doc = await loadVisible(actor, id);
  if (projectScopedBlocksNonProject(actor.apiKeyScope, doc.scope)) {
    throw forbidden("Project-scoped API keys cannot modify organization or department documents");
  }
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

/** Docs the actor can see, for pickers and global search (excludes superseded by default). */
export async function searchDocs(
  actor: Actor,
  q: string,
  limit = 10,
  filters?: {
    projectId?: number;
    docType?: (typeof DOC_TYPES)[number];
    discipline?: string;
    docStatus?: (typeof DOC_STATUSES)[number];
    pinnedForAi?: boolean;
    includeSuperseded?: boolean;
  },
) {
  return listDocs(actor, {
    view: "recent",
    q,
    limit,
    projectId: filters?.projectId,
    docType: filters?.docType,
    discipline: filters?.discipline,
    docStatus: filters?.docStatus,
    pinnedForAi: filters?.pinnedForAi,
    includeSuperseded: filters?.includeSuperseded ?? false,
  });
}
