import "server-only";
import { z } from "zod";
import {
  deleteAttachment,
  downloadAttachment,
  fileFromBase64,
  listAttachments,
  uploadTaskFile,
} from "../../services/attachments";
import { createComment, listComments } from "../../services/comments";
import { getDashboard } from "../../services/dashboard";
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
        author: c.author ? `${c.author.displayName} (@${c.author.username})` : null,
        body: c.body,
        viaAgent: c.viaAgent,
        createdAt: c.createdAt,
        editedAt: c.editedAt,
      })),
  }),

  defineTool({
    name: "add_comment",
    title: "Comment on task",
    description: "Posts a comment on a task as you; it is shown with an agent badge.",
    input: { task: ref.describe("Task key like PJ-12, or id"), body: z.string().trim().min(1).max(20_000).describe("Plain text or Markdown") },
    run: async (actor, a) => {
      const c = await createComment(actor, a.task, { body: a.body.trim() });
      return { id: c.id, task: String(a.task), createdAt: c.createdAt };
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
