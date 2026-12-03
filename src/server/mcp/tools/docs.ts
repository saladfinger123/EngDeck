import "server-only";
import { z } from "zod";
import { DISCIPLINE_CODE_RE, DOC_AI_POLICIES, DOC_STATUSES, DOC_TYPES } from "@/lib/doc-engineering";
import {
  appendDoc,
  appendDocInput,
  createDoc,
  createDocInput,
  deleteDoc,
  distillTaskDocInput,
  distillTaskToDoc,
  docSpaces,
  exportDocMarkdown,
  getDoc,
  getDocRevision,
  getProjectContext,
  initProjectDocSkeleton,
  listDocRevisions,
  listDeletedDocs,
  listDeletedDocsQuery,
  listDocTree,
  listDocs,
  listDocsQuery,
  PROJECT_CONTEXT_INCLUDES,
  restoreDoc,
  restoreDocRevision,
  searchDocs,
  setDocFlag,
  updateDoc,
  updateDocInput,
} from "../../services/docs";
import { coerceTiptapContent, tiptapToMarkdown } from "../../services/rich-text";
import { DOC_LINT_RULES } from "@/lib/doc-lint";
import { lintProjectDocs } from "../../services/doc-lint";
import { linkTaskDoc, listDocTasks, listTaskDocs, unlinkTaskDoc } from "../../services/task-docs";
import { ApiError } from "../../errors";
import { defineTool, ref } from "../define";
import { projectId } from "../resolve";

const person = (u: { username: string; displayName: string } | null | undefined) =>
  u ? `${u.displayName} (@${u.username})` : null;

const tiptapDoc = z
  .object({ type: z.literal("doc") })
  .passthrough()
  .describe("TipTap JSON document root: { type: \"doc\", content: [...] }");

function resolveContent(a: {
  content?: unknown;
  markdown?: string | null;
  contentText?: string | null;
}) {
  try {
    return coerceTiptapContent(a);
  } catch (err) {
    throw new ApiError("validation_failed", err instanceof Error ? err.message : "Invalid content");
  }
}

function docSummary(d: Awaited<ReturnType<typeof getDoc>>) {
  const markdown = d.content ? tiptapToMarkdown(d.content) : (d.contentText ?? "");
  return {
    id: d.id,
    title: d.title,
    scope: d.scope,
    parentId: d.parentId,
    projectId: d.projectId,
    departmentId: d.departmentId,
    docNo: d.docNo,
    docType: d.docType,
    discipline: d.discipline,
    revision: d.revision,
    docStatus: d.docStatus,
    supersededByDocId: d.supersededByDocId,
    supersededBy: d.supersededBy,
    sourceParty: d.sourceParty,
    effectiveDate: d.effectiveDate,
    pinnedForAi: d.pinnedForAi,
    aiPolicy: d.aiPolicy,
    revisionCount: d.revisionCount,
    content: d.content,
    contentText: d.contentText,
    markdown,
    path: d.path,
    children: d.children,
    backlinks: d.backlinks,
    author: person(d.author),
    updatedBy: person(d.updatedBy),
    isFavorite: d.isFavorite,
    isFollowing: d.isFollowing,
    followerCount: d.followerCount,
    canEdit: d.canEdit,
    updatedAt: d.updatedAt,
    createdAt: d.createdAt,
  };
}

export const docTools = [
  defineTool({
    name: "get_project_context",
    title: "Get project engineering context",
    description:
      "Read-only project briefing for AI agents: returns project metadata and requested sections via `include` (docs, openTasks, milestones, members, customFields, or 'all'; default ['docs']) within optional `maxChars` budget.",
    input: {
      project: ref.describe("Project key or id"),
      includeDocBody: z.boolean().default(true).describe("Include full markdown body of pinnedForAi docs (default true)"),
      include: z
        .union([z.array(z.enum(PROJECT_CONTEXT_INCLUDES)).min(1), z.literal("all")])
        .optional()
        .describe("Sections to include: docs, openTasks, milestones, members, customFields, or 'all' (default ['docs'])"),
      maxChars: z.number().int().min(500).max(200_000).optional().describe("Optional character budget for serialized context"),
    },
    readOnly: true,
    run: async (actor, a) =>
      getProjectContext(actor, a.project, {
        includeDocBody: a.includeDocBody,
        include: a.include,
        maxChars: a.maxChars,
      }),
  }),

  defineTool({
    name: "list_doc_spaces",
    title: "List doc spaces",
    description: "Returns project spaces, engineering discipline (department) spaces, and org template/glossary space you can browse.",
    input: {},
    readOnly: true,
    run: async (actor) => docSpaces(actor),
  }),

  defineTool({
    name: "list_doc_tree",
    title: "List doc tree",
    description: "Returns the document tree with engineering control fields (docNo, docType, discipline, revision, docStatus, pinnedForAi, aiPolicy). Optionally scoped to a project.",
    input: { project: ref.optional().describe("Project key or id to list that project's docs") },
    readOnly: true,
    run: async (actor, a) => {
      const projectIdNum = a.project === undefined ? undefined : await projectId(actor, a.project);
      return listDocTree(actor, { projectId: projectIdNum });
    },
  }),

  defineTool({
    name: "list_docs",
    title: "List docs",
    description:
      "Lists documents by view (recent, ai_context, baselines, drafts, favorites, following, visited) with optional engineering filters (project, docType, discipline, docStatus, pinnedForAi). Excludes superseded docs by default unless includeSuperseded=true.",
    input: {
      view: z.enum(["recent", "ai_context", "baselines", "drafts", "favorites", "following", "visited"]).default("recent"),
      query: z.string().max(200).optional(),
      project: ref.optional().describe("Filter by project key or id"),
      docType: z.enum(DOC_TYPES).optional(),
      discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).optional().describe("Discipline code from list_disciplines"),
      docStatus: z.enum(DOC_STATUSES).optional(),
      pinnedForAi: z.boolean().optional(),
      includeSuperseded: z.boolean().default(false).describe("Include superseded docs (default false)"),
      limit: z.number().int().min(1).max(100).default(20),
    },
    readOnly: true,
    run: async (actor, a) => {
      const projectIdNum = a.project === undefined ? undefined : await projectId(actor, a.project);
      return (
        await listDocs(
          actor,
          listDocsQuery.parse({
            view: a.view,
            q: a.query,
            projectId: projectIdNum,
            docType: a.docType,
            discipline: a.discipline,
            docStatus: a.docStatus,
            pinnedForAi: a.pinnedForAi,
            includeSuperseded: a.includeSuperseded,
            limit: a.limit,
          }),
        )
      ).map((d) => ({
        id: d.id,
        docNo: d.docNo,
        title: d.title,
        scope: d.scope,
        project: d.project?.key ?? null,
        department: d.department?.name ?? null,
        docType: d.docType,
        discipline: d.discipline,
        revision: d.revision,
        docStatus: d.docStatus,
        sourceParty: d.sourceParty,
        effectiveDate: d.effectiveDate,
        pinnedForAi: d.pinnedForAi,
        aiPolicy: d.aiPolicy,
        excerpt: d.excerpt,
        updatedAt: d.updatedAt,
        updatedBy: person(d.updatedBy),
      }));
    },
  }),

  defineTool({
    name: "search_docs",
    title: "Search docs",
    description:
      "Full-text search over document titles, doc numbers, source parties, and body text. Supports project/docNo/docType/discipline/docStatus/pinnedForAi filters and excludes superseded docs by default unless includeSuperseded=true.",
    input: {
      query: z.string().min(1).max(200),
      project: ref.optional().describe("Filter by project key or id"),
      docNo: z.string().trim().max(80).optional().describe("Filter by document number"),
      docType: z.enum(DOC_TYPES).optional(),
      discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).optional().describe("Discipline code from list_disciplines"),
      docStatus: z.enum(DOC_STATUSES).optional(),
      pinnedForAi: z.boolean().optional(),
      includeSuperseded: z.boolean().default(false),
      limit: z.number().int().min(1).max(50).default(10),
    },
    readOnly: true,
    run: async (actor, a) => {
      const projectIdNum = a.project === undefined ? undefined : await projectId(actor, a.project);
      return searchDocs(actor, a.query, a.limit, {
        projectId: projectIdNum,
        docNo: a.docNo,
        docType: a.docType,
        discipline: a.discipline,
        docStatus: a.docStatus,
        pinnedForAi: a.pinnedForAi,
        includeSuperseded: a.includeSuperseded,
      });
    },
  }),

  defineTool({
    name: "get_doc",
    title: "Get doc",
    description:
      "Returns a document including engineering control metadata (docNo, docType, discipline, revision, docStatus, supersededBy, sourceParty, effectiveDate, pinnedForAi, aiPolicy), TipTap JSON (`content`), plain `contentText`, Markdown (`markdown` with tables), path, children, backlinks (visible docs linking to this page), and updatedAt (use as expectedUpdatedAt for safe writes).",
    input: { docId: z.number().int().positive() },
    readOnly: true,
    run: async (actor, a) => docSummary(await getDoc(actor, a.docId)),
  }),

  defineTool({
    name: "list_doc_revisions",
    title: "List doc revisions",
    description: "Returns saved revision snapshots for a document (newest first).",
    input: { docId: z.number().int().positive() },
    readOnly: true,
    run: async (actor, a) => listDocRevisions(actor, a.docId),
  }),

  defineTool({
    name: "get_doc_revision",
    title: "Get doc revision",
    description: "Returns a single saved revision snapshot (including TipTap JSON, contentText, markdown, and metadata) for a document.",
    input: {
      docId: z.number().int().positive(),
      revisionId: z.number().int().positive(),
    },
    readOnly: true,
    run: async (actor, a) => getDocRevision(actor, a.docId, a.revisionId),
  }),

  defineTool({
    name: "restore_doc_revision",
    title: "Restore doc revision",
    description:
      "Restores a document back to a saved revision snapshot after backing up the current state as a new snapshot. Respects aiPolicy (blocked on read_only and append_only).",
    input: {
      docId: z.number().int().positive(),
      revisionId: z.number().int().positive(),
    },
    run: async (actor, a) => {
      const d = await restoreDocRevision(actor, a.docId, a.revisionId);
      return {
        id: d.id,
        docNo: d.docNo,
        title: d.title,
        revision: d.revision,
        docStatus: d.docStatus,
        aiPolicy: d.aiPolicy,
        revisionCount: d.revisionCount,
        updatedAt: d.updatedAt,
        markdown: tiptapToMarkdown(d.content),
      };
    },
  }),

  defineTool({
    name: "create_doc",
    title: "Create doc",
    description:
      "Creates an engineering wiki page with optional document control fields and idempotencyKey (deduplicated per space). Prefer `markdown` (supports headings, lists, checklists, tables, links) or `content` (TipTap JSON). scope=project|department|org.",
    input: {
      title: z.string().min(1).max(300),
      scope: z.enum(["org", "department", "project"]).default("org"),
      project: ref.optional().describe("Project key/id when scope=project"),
      departmentId: z.number().int().positive().optional().describe("Discipline/department space id when scope=department"),
      parentId: z.number().int().positive().optional(),
      docNo: z.string().max(80).optional(),
      docType: z.enum(DOC_TYPES).optional(),
      discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).optional().describe("Discipline code from list_disciplines"),
      revision: z.string().max(24).optional(),
      docStatus: z.enum(DOC_STATUSES).default("draft"),
      sourceParty: z.string().max(120).optional(),
      effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      pinnedForAi: z.boolean().default(false),
      aiPolicy: z.enum(DOC_AI_POLICIES).default("editable"),
      content: tiptapDoc.optional(),
      markdown: z.string().max(100_000).optional().describe("Markdown body converted to TipTap (supports GFM tables)"),
      contentText: z.string().max(100_000).optional().describe("Alias for markdown (legacy)"),
      idempotencyKey: z.string().trim().min(1).max(128).nullable().optional().describe("Optional client idempotency key (scoped per space) for safe retries"),
    },
    run: async (actor, a) => {
      const projectIdNum = a.project === undefined ? undefined : await projectId(actor, a.project);
      const content = resolveContent(a);
      const d = await createDoc(
        actor,
        createDocInput.parse({
          title: a.title,
          scope: a.scope,
          departmentId: a.departmentId,
          projectId: projectIdNum,
          parentId: a.parentId,
          docNo: a.docNo,
          docType: a.docType,
          discipline: a.discipline,
          revision: a.revision,
          docStatus: a.docStatus,
          sourceParty: a.sourceParty,
          effectiveDate: a.effectiveDate,
          pinnedForAi: a.pinnedForAi,
          aiPolicy: a.aiPolicy,
          content,
          idempotencyKey: a.idempotencyKey,
        }),
      );
      return {
        id: d.id,
        docNo: d.docNo,
        title: d.title,
        scope: d.scope,
        projectId: d.projectId,
        parentId: d.parentId,
        docType: d.docType,
        docStatus: d.docStatus,
        aiPolicy: d.aiPolicy,
        updatedAt: d.updatedAt,
        markdown: tiptapToMarkdown(d.content),
        ...("deduplicated" in d && d.deduplicated ? { deduplicated: true } : {}),
      };
    },
  }),

  defineTool({
    name: "update_doc",
    title: "Update doc",
    description:
      "Updates a document's title, body, or engineering metadata. Respects aiPolicy (blocked on read_only and append_only; use append_doc for append_only docs). Pass expectedUpdatedAt from get_doc for optimistic concurrency protection.",
    input: {
      docId: z.number().int().positive(),
      title: z.string().min(1).max(300).optional(),
      content: tiptapDoc.nullish(),
      markdown: z.string().max(100_000).nullable().optional(),
      contentText: z.string().max(100_000).nullable().optional(),
      expectedUpdatedAt: z.iso.datetime().optional().describe("ISO timestamp from get_doc.updatedAt for optimistic concurrency check"),
      docNo: z.string().max(80).nullable().optional(),
      docType: z.enum(DOC_TYPES).nullable().optional(),
      discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullable().optional().describe("Discipline code from list_disciplines, or null"),
      revision: z.string().max(24).nullable().optional(),
      docStatus: z.enum(DOC_STATUSES).optional(),
      supersededByDocId: z.number().int().positive().nullable().optional(),
      sourceParty: z.string().max(120).nullable().optional(),
      effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      pinnedForAi: z.boolean().optional(),
      changeNote: z.string().max(300).optional(),
    },
    run: async (actor, a) => {
      const patch: Record<string, unknown> = {};
      if (a.title !== undefined) patch.title = a.title;
      const content = resolveContent(a);
      if (content !== undefined) patch.content = content;
      if (a.expectedUpdatedAt !== undefined) patch.expectedUpdatedAt = a.expectedUpdatedAt;
      if (a.docNo !== undefined) patch.docNo = a.docNo;
      if (a.docType !== undefined) patch.docType = a.docType;
      if (a.discipline !== undefined) patch.discipline = a.discipline;
      if (a.revision !== undefined) patch.revision = a.revision;
      if (a.docStatus !== undefined) patch.docStatus = a.docStatus;
      if (a.supersededByDocId !== undefined) patch.supersededByDocId = a.supersededByDocId;
      if (a.sourceParty !== undefined) patch.sourceParty = a.sourceParty;
      if (a.effectiveDate !== undefined) patch.effectiveDate = a.effectiveDate;
      if (a.pinnedForAi !== undefined) patch.pinnedForAi = a.pinnedForAi;
      if (a.changeNote !== undefined) patch.changeNote = a.changeNote;
      const d = await updateDoc(actor, a.docId, updateDocInput.parse(patch));
      return {
        id: d.id,
        docNo: d.docNo,
        title: d.title,
        revision: d.revision,
        docStatus: d.docStatus,
        aiPolicy: d.aiPolicy,
        updatedAt: d.updatedAt,
        markdown: tiptapToMarkdown(d.content),
      };
    },
  }),

  defineTool({
    name: "append_doc",
    title: "Append to doc",
    description:
      "Safely appends Markdown or TipTap content to the end of an existing document without overwriting prior content. Allowed on append_only and editable docs; blocked on read_only docs. Automatically snapshots a revision first.",
    input: {
      docId: z.number().int().positive(),
      heading: z.string().max(200).optional().describe("Optional H2 section heading inserted before the appended block"),
      markdown: z.string().min(1).max(100_000).optional().describe("Markdown block to append (supports GFM tables)"),
      content: tiptapDoc.optional(),
      contentText: z.string().min(1).max(100_000).optional(),
      separator: z.boolean().default(true).describe("Insert a horizontal rule before appended section (default true)"),
      expectedUpdatedAt: z.iso.datetime().optional().describe("Optional ISO timestamp from get_doc.updatedAt for optimistic concurrency check"),
      changeNote: z.string().max(300).optional(),
    },
    run: async (actor, a) => {
      const d = await appendDoc(
        actor,
        a.docId,
        appendDocInput.parse({
          heading: a.heading,
          markdown: a.markdown,
          content: a.content,
          contentText: a.contentText,
          separator: a.separator,
          expectedUpdatedAt: a.expectedUpdatedAt,
          changeNote: a.changeNote,
        }),
      );
      return {
        id: d.id,
        title: d.title,
        updatedAt: d.updatedAt,
        revisionCount: d.revisionCount,
        markdown: tiptapToMarkdown(d.content),
      };
    },
  }),

  defineTool({
    name: "distill_task_to_doc",
    title: "Distill task into knowledge base doc",
    description:
      "Distills a task's description, follow-ups, closures, and attachments into a new project document (mode='create') or appends to an existing project doc (mode='append'), and automatically links the doc to the task.",
    input: {
      task: ref.describe("Task key like PJ-12, or id"),
      mode: z.enum(["create", "append"]).describe("'create' a new project doc or 'append' to an existing doc in the same project"),
      docId: z.number().int().positive().optional().describe("Target doc id (required when mode='append')"),
      heading: z.string().trim().max(200).optional().describe("Optional H2 heading when mode='append'"),
      title: z.string().trim().min(1).max(300).optional().describe("Doc title when mode='create' (defaults to '[KEY] Title')"),
      parentId: z.number().int().positive().nullable().optional().describe("Optional parent folder id when mode='create'"),
      docNo: z.string().trim().max(80).nullable().optional(),
      docType: z.enum(DOC_TYPES).default("archive").optional(),
      discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullable().optional().describe("Discipline code from list_disciplines"),
      revision: z.string().trim().max(24).nullable().optional(),
      docStatus: z.enum(DOC_STATUSES).default("effective").optional(),
      sourceParty: z.string().trim().max(120).nullable().optional(),
      pinnedForAi: z.boolean().default(false).optional(),
      aiPolicy: z.enum(DOC_AI_POLICIES).default("append_only").optional(),
      markdown: z.string().trim().min(1).max(100_000).optional().describe("Optional custom markdown; omit to auto-generate from task"),
    },
    run: async (actor, a) => {
      const payload =
        a.mode === "append"
          ? distillTaskDocInput.parse({
              mode: "append",
              docId: a.docId,
              heading: a.heading,
              markdown: a.markdown,
            })
          : distillTaskDocInput.parse({
              mode: "create",
              title: a.title,
              parentId: a.parentId,
              docNo: a.docNo,
              docType: a.docType,
              discipline: a.discipline,
              revision: a.revision,
              docStatus: a.docStatus,
              sourceParty: a.sourceParty,
              pinnedForAi: a.pinnedForAi,
              aiPolicy: a.aiPolicy,
              markdown: a.markdown,
            });
      return distillTaskToDoc(actor, a.task, payload);
    },
  }),

  defineTool({
    name: "init_project_doc_skeleton",
    title: "Initialize project engineering doc skeleton",
    description:
      "Idempotently creates the standard 5 engineering project folders (00..04) and a pinned AI project brief card without overwriting existing docs.",
    input: { project: ref.describe("Project key or id") },
    run: async (actor, a) => initProjectDocSkeleton(actor, a.project),
  }),

  defineTool({
    name: "delete_doc",
    title: "Delete doc",
    description: "Soft-deletes a document (blocked when aiPolicy is read_only or append_only).",
    input: { docId: z.number().int().positive() },
    destructive: true,
    run: async (actor, a) => {
      await deleteDoc(actor, a.docId);
      return { deleted: true, docId: a.docId };
    },
  }),

  defineTool({
    name: "set_doc_flag",
    title: "Favorite or follow a doc",
    description: "Toggles favorite or follow on a document.",
    input: {
      docId: z.number().int().positive(),
      flag: z.enum(["favorite", "follow"]),
      on: z.boolean(),
    },
    run: async (actor, a) => {
      await setDocFlag(actor, a.docId, a.flag, a.on);
      return { docId: a.docId, flag: a.flag, on: a.on };
    },
  }),

  defineTool({
    name: "list_task_docs",
    title: "List docs linked to a task",
    description: "Returns wiki pages linked to a task.",
    input: { task: ref },
    readOnly: true,
    run: async (actor, a) => listTaskDocs(actor, a.task),
  }),

  defineTool({
    name: "link_task_doc",
    title: "Link doc to task",
    description: "Links an existing document to a task.",
    input: { task: ref, docId: z.number().int().positive() },
    run: async (actor, a) => {
      await linkTaskDoc(actor, a.task, a.docId);
      return listTaskDocs(actor, a.task);
    },
  }),

  defineTool({
    name: "unlink_task_doc",
    title: "Unlink doc from task",
    description: "Removes a document link from a task.",
    input: { task: ref, docId: z.number().int().positive() },
    destructive: true,
    run: async (actor, a) => {
      await unlinkTaskDoc(actor, a.task, a.docId);
      return listTaskDocs(actor, a.task);
    },
  }),

  defineTool({
    name: "list_doc_tasks",
    title: "List tasks linked to a doc",
    description: "Returns tasks linked to a document.",
    input: { docId: z.number().int().positive() },
    readOnly: true,
    run: async (actor, a) =>
      (await listDocTasks(actor, a.docId)).map((t) => ({
        id: t.id,
        key: t.key,
        title: t.title,
        status: t.status.key,
        statusCategory: t.status.category,
      })),
  }),

  defineTool({
    name: "list_deleted_docs",
    title: "List deleted docs in trash",
    description: "Lists soft-deleted knowledge base documents where you have edit/manage access, including `canRestore` and `projectArchived` flags.",
    input: {
      scope: z.enum(["org", "department", "project"]).optional().describe("Optional space scope filter"),
      project: ref.optional().describe("Optional project key or id"),
      limit: z.number().int().min(1).max(200).default(50),
    },
    readOnly: true,
    run: async (actor, a) => {
      const projectIdNum = a.project === undefined ? undefined : await projectId(actor, a.project);
      return listDeletedDocs(
        actor,
        listDeletedDocsQuery.parse({
          scope: a.scope,
          projectId: projectIdNum,
          limit: a.limit,
        }),
      );
    },
  }),

  defineTool({
    name: "restore_doc",
    title: "Restore deleted doc",
    description: "Restores a soft-deleted document and its deleted descendants in one transaction (respects project archive status and aiPolicy; reparents root if original parent is absent).",
    input: { docId: z.number().int().positive().describe("Soft-deleted document id") },
    run: async (actor, a) => restoreDoc(actor, a.docId),
  }),

  defineTool({
    name: "export_doc_markdown",
    title: "Export doc as Markdown",
    description: "Exports a document (and optionally its descendant subtree in DFS order) as Markdown with YAML frontmatter (title, docNo, docType, discipline, revision, docStatus, sourceParty, effectiveDate).",
    input: {
      docId: z.number().int().positive().describe("Document id"),
      includeChildren: z.boolean().default(false).describe("Include child pages in DFS order"),
    },
    readOnly: true,
    run: async (actor, a) => exportDocMarkdown(actor, a.docId, { includeChildren: a.includeChildren }),
  }),

  defineTool({
    name: "lint_project_docs",
    title: "Lint project knowledge base health",
    description:
      "Read-only deterministic health check for a project's knowledge base: detects pinned_overflow, duplicate_doc_no, superseded_ref, stale_draft, missing_meta, and orphan_doc, and returns schemaDocId/logDocId when present.",
    input: {
      project: ref.describe("Project key (e.g. PJ) or numeric id"),
      staleDraftDays: z.number().int().min(1).max(365).optional(),
      maxPinnedDocs: z.number().int().min(1).max(20).optional(),
      maxPinnedChars: z.number().int().min(200).max(50000).optional(),
      rules: z.array(z.enum(DOC_LINT_RULES)).optional(),
    },
    readOnly: true,
    run: async (actor, a) =>
      lintProjectDocs(actor, a.project, {
        staleDraftDays: a.staleDraftDays,
        maxPinnedDocs: a.maxPinnedDocs,
        maxPinnedChars: a.maxPinnedChars,
        rules: a.rules,
      }),
  }),
];
