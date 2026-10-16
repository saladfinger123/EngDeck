import "server-only";
import { z } from "zod";
import {
  createDoc,
  createDocInput,
  deleteDoc,
  docSpaces,
  getDoc,
  listDocTree,
  listDocs,
  listDocsQuery,
  searchDocs,
  setDocFlag,
  updateDoc,
  updateDocInput,
} from "../../services/docs";
import { coerceTiptapContent, tiptapToMarkdown } from "../../services/rich-text";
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
    content: d.content,
    contentText: d.contentText,
    markdown,
    path: d.path,
    children: d.children,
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
    name: "list_doc_spaces",
    title: "List doc spaces",
    description: "Returns org / department / project spaces you can browse in the knowledge base.",
    input: {},
    readOnly: true,
    run: async (actor) => docSpaces(actor),
  }),

  defineTool({
    name: "list_doc_tree",
    title: "List doc tree",
    description: "Returns the document tree. Optionally scoped to a project; omit project for the org tree plus accessible spaces.",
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
    description: "Lists documents by view: recent, favorites, following or visited. Optional free-text query.",
    input: {
      view: z.enum(["recent", "favorites", "following", "visited"]).default("recent"),
      query: z.string().max(200).optional(),
      limit: z.number().int().min(1).max(100).default(20),
    },
    readOnly: true,
    run: async (actor, a) =>
      (await listDocs(actor, listDocsQuery.parse({ view: a.view, q: a.query, limit: a.limit }))).map((d) => ({
        id: d.id,
        title: d.title,
        scope: d.scope,
        project: d.project?.key ?? null,
        department: d.department?.name ?? null,
        excerpt: d.excerpt,
        updatedAt: d.updatedAt,
        updatedBy: person(d.updatedBy),
      })),
  }),

  defineTool({
    name: "search_docs",
    title: "Search docs",
    description: "Full-text search over document titles and body text you can see.",
    input: { query: z.string().min(1).max(200), limit: z.number().int().min(1).max(50).default(10) },
    readOnly: true,
    run: async (actor, a) => searchDocs(actor, a.query, a.limit),
  }),

  defineTool({
    name: "get_doc",
    title: "Get doc",
    description:
      "Returns a document including TipTap JSON (`content`), plain `contentText`, agent-friendly `markdown` (headings/lists/checklists/links), path, children and favorite/follow state.",
    input: { docId: z.number().int().positive() },
    readOnly: true,
    run: async (actor, a) => docSummary(await getDoc(actor, a.docId)),
  }),

  defineTool({
    name: "create_doc",
    title: "Create doc",
    description:
      "Creates a wiki page. Prefer `content` (TipTap JSON) or `markdown` so headings, lists, checklists, bold and links round-trip; `contentText` is treated as Markdown for compatibility. scope=org|department|project.",
    input: {
      title: z.string().min(1).max(300),
      scope: z.enum(["org", "department", "project"]).default("org"),
      project: ref.optional().describe("Project key/id when scope=project"),
      departmentId: z.number().int().positive().optional(),
      parentId: z.number().int().positive().optional(),
      content: tiptapDoc.optional(),
      markdown: z.string().max(100_000).optional().describe("Markdown body converted to TipTap"),
      contentText: z.string().max(100_000).optional().describe("Alias for markdown (legacy)"),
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
          content,
        }),
      );
      return { id: d.id, title: d.title, scope: d.scope, projectId: d.projectId, parentId: d.parentId, markdown: tiptapToMarkdown(d.content) };
    },
  }),

  defineTool({
    name: "update_doc",
    title: "Update doc",
    description:
      "Updates a document's title and/or body. Prefer `content` (TipTap JSON) or `markdown`; `contentText` is treated as Markdown. Pass null to clear the body.",
    input: {
      docId: z.number().int().positive(),
      title: z.string().min(1).max(300).optional(),
      content: tiptapDoc.nullish(),
      markdown: z.string().max(100_000).nullable().optional(),
      contentText: z.string().max(100_000).nullable().optional(),
    },
    run: async (actor, a) => {
      const patch: z.infer<typeof updateDocInput> = {};
      if (a.title !== undefined) patch.title = a.title;
      const content = resolveContent(a);
      if (content !== undefined) patch.content = content;
      const d = await updateDoc(actor, a.docId, updateDocInput.parse(patch));
      return { id: d.id, title: d.title, updatedAt: d.updatedAt, markdown: tiptapToMarkdown(d.content) };
    },
  }),

  defineTool({
    name: "delete_doc",
    title: "Delete doc",
    description: "Soft-deletes a document.",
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
];
