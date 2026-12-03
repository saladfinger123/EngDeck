import "server-only";
import { z } from "zod";
import { DISCIPLINE_CODE_RE, DOC_STATUSES } from "@/lib/doc-engineering";
import { ApiError } from "../../errors";
import {
  deleteAttachment,
  downloadAttachment,
  fileFromBase64,
  listAttachments,
  uploadTaskFile,
} from "../../services/attachments";
import { createComment, listComments } from "../../services/comments";
import { getDashboard } from "../../services/dashboard";
import { listNotifications, listNotificationsQuery, markNotificationsRead, markReadInput } from "../../services/notifications";
import { globalSearch, searchQuery } from "../../services/search";
import { getUser } from "../../services/users";
import { defineTool, ref } from "../define";
import { compactTask } from "../resolve";

export const commentTools = [
  defineTool({
    name: "list_comments",
    title: "List task comments",
    description: "Returns a task's comments, oldest first. `viaAgent` marks comments posted through MCP or the API.",
    input: { task: ref.describe("Task key like PJ-12, or id") },
    readOnly: true,
    run: async (actor, a) =>
      (await listComments(actor, a.task)).map((c) => ({
        id: c.id,
        parentId: c.parentId,
        author: c.author ? `${c.author.displayName} (@${c.author.username})` : null,
        body: c.body,
        reactions: c.reactions.map((r) => ({ emoji: r.emoji, count: r.count })),
        viaAgent: c.viaAgent,
        createdAt: c.createdAt,
        editedAt: c.editedAt,
      })),
  }),

  defineTool({
    name: "add_comment",
    title: "Comment on task",
    description: "Posts a comment (or reply when parentId is set) on a task as you; shown with an agent badge. Supports @username mentions.",
    input: {
      task: ref.describe("Task key like PJ-12, or id"),
      body: z.string().trim().min(1).max(20_000).describe("Plain text or Markdown (supports @username and [KEY-N](/tasks/KEY-N))"),
      parentId: z.number().int().positive().optional().describe("Optional parent comment id to reply to"),
    },
    run: async (actor, a) => {
      const c = await createComment(actor, a.task, { body: a.body.trim(), parentId: a.parentId });
      return { id: c.id, parentId: c.parentId, task: String(a.task), createdAt: c.createdAt };
    },
  }),
];

export const dashboardTools = [
  defineTool({
    name: "whoami",
    title: "Current user",
    description: "Returns the user this API key acts as, including role and department.",
    input: {},
    readOnly: true,
    run: async (actor) => {
      const u = await getUser(actor.user.id);
      return { id: u.id, username: u.username, displayName: u.displayName, role: u.role, department: u.departmentName, title: u.title };
    },
  }),

  defineTool({
    name: "get_dashboard",
    title: "My dashboard",
    description:
      "Returns your work overview: counts (assigned, reviewing, pending review, in progress, overdue, due within 7 days, done this week), upcoming tasks by due date, and tasks waiting for your review.",
    input: {},
    readOnly: true,
    run: async (actor) => {
      const d = await getDashboard(actor);
      return { counts: d.counts, upcoming: d.upcoming.map(compactTask), reviewQueue: d.reviewQueue.map(compactTask) };
    },
  }),
];

export const searchTools = [
  defineTool({
    name: "global_search",
    title: "Global search",
    description:
      "Searches across tasks (title, description, KEY-N, and follow-ups), projects (name, key), and docs (title, body, docNo). Supports optional project, discipline, docStatus, and docNo filters.",
    input: {
      query: z.string().trim().min(1).max(200).describe("Search keyword or KEY-N"),
      project: ref.optional().describe("Optional project key or id"),
      discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).optional().describe("Discipline code from list_disciplines"),
      docStatus: z.enum(DOC_STATUSES).optional().describe("Optional doc status filter"),
      docNo: z.string().trim().max(80).optional().describe("Optional document number filter"),
      limit: z.number().int().min(1).max(50).default(8),
    },
    readOnly: true,
    run: async (actor, a) =>
      globalSearch(
        actor,
        searchQuery.parse({
          q: a.query,
          limit: a.limit,
          project: a.project === undefined ? undefined : String(a.project),
          discipline: a.discipline,
          docStatus: a.docStatus,
          docNo: a.docNo,
        }),
      ),
  }),
];

export const notificationTools = [
  defineTool({
    name: "list_notifications",
    title: "List notifications",
    description: "Returns your notifications (respecting project-scoped API key whitelists), newest first.",
    input: {
      unread: z.boolean().optional().describe("Only return unread notifications when true"),
      before: z.number().int().positive().optional().describe("Pagination cursor: return notifications with id < before"),
      limit: z.number().int().min(1).max(100).default(30),
    },
    readOnly: true,
    run: async (actor, a) =>
      listNotifications(
        actor,
        listNotificationsQuery.parse({
          unread: a.unread === undefined ? undefined : a.unread ? "true" : "false",
          before: a.before,
          limit: a.limit,
        }),
      ),
  }),

  defineTool({
    name: "mark_notifications_read",
    title: "Mark notifications as read",
    description: "Marks specific notification ids or all visible unread notifications as read.",
    input: {
      ids: z.array(z.number().int().positive()).max(500).optional().describe("Notification ids to mark as read"),
      all: z.boolean().optional().describe("Set true to mark all visible unread notifications as read"),
    },
    run: async (actor, a) => {
      if (!a.all && !a.ids?.length) {
        throw new ApiError("validation_failed", "Provide ids or all=true");
      }
      await markNotificationsRead(actor, markReadInput.parse({ ids: a.ids, all: a.all }));
      return { ok: true, all: !!a.all, count: a.ids?.length ?? null };
    },
  }),
];

export const attachmentTools = [
  defineTool({
    name: "list_attachments",
    title: "List task attachments",
    description: "Lists files attached to a task with size, uploader and a download path (relative to the EngDeck URL; requires the same Bearer key).",
    input: { task: ref.describe("Task key like PJ-12, or id") },
    readOnly: true,
    run: async (actor, a) =>
      (await listAttachments(actor, a.task)).map((f) => ({
        id: f.id,
        filename: f.filename,
        mimeType: f.mimeType,
        size: f.size,
        uploader: f.uploader?.username ?? null,
        createdAt: f.createdAt,
        url: f.url,
      })),
  }),

  defineTool({
    name: "upload_attachment",
    title: "Upload task attachment",
    description:
      "Attaches a file to a task. Pass the file as base64 (`contentBase64`) with `filename` and optional `mimeType`. Recorded in the change log as via agent. Returns the updated attachment list.",
    input: {
      task: ref.describe("Task key like PJ-12, or id"),
      filename: z.string().min(1).max(255),
      contentBase64: z.string().min(1).describe("Raw file bytes encoded as base64"),
      mimeType: z.string().max(120).optional().describe("e.g. application/pdf, image/png"),
    },
    run: async (actor, a) => {
      const file = fileFromBase64(a.filename, a.contentBase64, a.mimeType);
      const uploaded = await uploadTaskFile(actor, a.task, file);
      const list = await listAttachments(actor, a.task);
      return {
        uploaded,
        attachments: list.map((f) => ({
          id: f.id,
          filename: f.filename,
          mimeType: f.mimeType,
          size: f.size,
          uploader: f.uploader?.username ?? null,
          createdAt: f.createdAt,
          url: f.url,
        })),
      };
    },
  }),

  defineTool({
    name: "download_attachment",
    title: "Download attachment",
    description: "Downloads an attachment by id and returns its bytes as base64 plus metadata.",
    input: { attachmentId: z.number().int().positive() },
    readOnly: true,
    run: async (actor, a) => downloadAttachment(actor, a.attachmentId),
  }),

  defineTool({
    name: "delete_attachment",
    title: "Delete attachment",
    description: "Deletes an attachment. Only the uploader or project admins can delete. Recorded as via agent.",
    input: { attachmentId: z.number().int().positive() },
    destructive: true,
    run: async (actor, a) => {
      await deleteAttachment(actor, a.attachmentId);
      return { deleted: true, attachmentId: a.attachmentId };
    },
  }),
];
