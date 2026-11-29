import "server-only";
import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { isProjectScopedKey } from "../api-key-scope";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";
import { deleteObject, getObject, putObject } from "../storage";
import { logChange, userSummaryColumns } from "./common";
import { assertCanEditContent, memberRole } from "./projects";
import { taskIdFor } from "./tasks";

const A = schema.attachments;

export const maxAttachmentBytes = () => (Number(process.env.ATTACHMENT_MAX_MB) || 50) * 1024 * 1024;

export async function listAttachments(actor: Actor, taskRef: string | number) {
  const { id, projectId } = await taskIdFor(actor, taskRef);
  const role = isAdmin(actor) ? "admin" : await memberRole(projectId, actor.user.id);
  const manage = role === "admin" || role === "owner";
  const rows = await db
    .select({ a: A, uploader: userSummaryColumns })
    .from(A)
    .leftJoin(schema.users, eq(schema.users.id, A.uploaderId))
    .where(eq(A.taskId, id))
    .orderBy(desc(A.createdAt));
  return rows.map((r) => ({
    id: r.a.id,
    filename: r.a.filename,
    mimeType: r.a.mimeType,
    size: r.a.size,
    createdAt: r.a.createdAt,
    uploader: r.uploader,
    url: `/api/v1/attachments/${r.a.id}`,
    canDelete: role !== "viewer" && (manage || r.a.uploaderId === actor.user.id),
  }));
}

export type AttachmentDTO = Awaited<ReturnType<typeof listAttachments>>[number];

function safeFilename(name: string) {
  const base = name.replace(/[\\/]/g, "_").replace(/[\u0000-\u001f]/g, "").trim();
  return (base || "file").slice(-255);
}

async function storeFile(actor: Actor, file: File, values: { taskId?: number; docId?: number; projectId?: number | null }) {
  if (file.size === 0) throw new ApiError("bad_request", "The file is empty");
  if (file.size > maxAttachmentBytes()) {
    throw new ApiError("payload_too_large", `Files may be at most ${Math.round(maxAttachmentBytes() / 1048576)} MB`, { code: "too_large" });
  }
  const filename = safeFilename(file.name);
  const now = new Date();
  const key = `attachments/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${randomUUID()}`;
  const mimeType = (file.type || "application/octet-stream").slice(0, 120);
  const storageKey = await putObject(key, new Uint8Array(await file.arrayBuffer()), mimeType);
  try {
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(A)
        .values({
          taskId: values.taskId ?? null,
          docId: values.docId ?? null,
          uploaderId: actor.user.id,
          filename,
          storageKey,
          mimeType,
          size: file.size,
        })
        .returning({ id: A.id });
      if (values.taskId) {
        await tx.update(schema.tasks).set({ updatedAt: new Date() }).where(eq(schema.tasks.id, values.taskId));
        await logChange(tx, actor, {
          entityType: "task",
          entityId: values.taskId,
          projectId: values.projectId ?? null,
          action: "attachment_added",
          meta: { attachmentId: row.id, filename, size: file.size },
        });
      } else if (values.docId) {
        await logChange(tx, actor, {
          entityType: "doc",
          entityId: values.docId,
          projectId: values.projectId ?? null,
          action: "attachment_added",
          meta: { attachmentId: row.id, filename, size: file.size },
        });
      }
      return row.id;
    });
    return { id, filename, mimeType, size: file.size, url: `/api/v1/attachments/${id}` };
  } catch (err) {
    await deleteObject(storageKey).catch(() => undefined);
    throw err;
  }
}

/** Estimates decoded byte length of a base64 string without allocating a decoded Buffer. */
export function estimateBase64Bytes(b64: string): number {
  let len = 0;
  let last1 = "";
  let last2 = "";
  for (let i = 0; i < b64.length; i++) {
    const ch = b64[i];
    if (ch === " " || ch === "\n" || ch === "\r" || ch === "\t") continue;
    len++;
    last2 = last1;
    last1 = ch;
  }
  if (len === 0) return 0;
  const padding = last1 === "=" ? (last2 === "=" ? 2 : 1) : 0;
  return Math.max(0, Math.floor((len * 3) / 4) - padding);
}

/** Build a File from base64 (MCP / API clients that cannot send multipart). */
export function fileFromBase64(filename: string, contentBase64: string, mimeType?: string | null) {
  const maxBytes = maxAttachmentBytes();
  const estimated = estimateBase64Bytes(contentBase64);
  if (estimated === 0) throw new ApiError("bad_request", "The file is empty");
  if (estimated > maxBytes) {
    throw new ApiError("bad_request", `Files may be at most ${Math.round(maxBytes / 1048576)} MB`, { code: "too_large" });
  }
  let buf: Buffer;
  try {
    buf = Buffer.from(contentBase64, "base64");
  } catch {
    throw new ApiError("bad_request", "Invalid base64 content");
  }
  if (!buf.byteLength) throw new ApiError("bad_request", "The file is empty");
  if (buf.byteLength > maxBytes) {
    throw new ApiError("bad_request", `Files may be at most ${Math.round(maxBytes / 1048576)} MB`, { code: "too_large" });
  }
  const view = new Uint8Array(buf.buffer as ArrayBuffer, buf.byteOffset, buf.byteLength);
  return new File([view], safeFilename(filename), {
    type: (mimeType || "application/octet-stream").slice(0, 120),
  });
}

export async function addAttachment(actor: Actor, taskRef: string | number, file: File) {
  const { id: taskId, projectId } = await taskIdFor(actor, taskRef, { edit: true });
  await storeFile(actor, file, { taskId, projectId });
  return listAttachments(actor, taskId);
}

/** List all attachments uploaded to a wiki page (original files & images). */
export async function listDocAttachments(actor: Actor, docId: number) {
  const { getDoc } = await import("./docs");
  const doc = await getDoc(actor, docId);
  const projectScopedNonProject = isProjectScopedKey(actor.apiKeyScope) && doc.scope !== "project";
  let archivedProject = false;
  if (doc.scope === "project" && doc.projectId != null) {
    const [p] = await db
      .select({ status: schema.projects.status })
      .from(schema.projects)
      .where(eq(schema.projects.id, doc.projectId));
    archivedProject = p?.status === "archived";
  }
  const rows = await db
    .select({ a: A, uploader: userSummaryColumns })
    .from(A)
    .leftJoin(schema.users, eq(schema.users.id, A.uploaderId))
    .where(eq(A.docId, doc.id))
    .orderBy(desc(A.createdAt));
  return rows.map((r) => ({
    id: r.a.id,
    filename: r.a.filename,
    mimeType: r.a.mimeType,
    size: r.a.size,
    createdAt: r.a.createdAt,
    uploader: r.uploader,
    url: `/api/v1/attachments/${r.a.id}`,
    canDelete: !projectScopedNonProject && !archivedProject && (doc.canEdit || isAdmin(actor) || r.a.uploaderId === actor.user.id),
  }));
}

/** Attach a file to a wiki page (used by the rich-text image uploader and original-files panel). */
export async function addDocAttachment(actor: Actor, docId: number, file: File) {
  const { getDoc } = await import("./docs");
  const doc = await getDoc(actor, docId);
  if (!doc.canEdit) throw forbidden("You cannot attach files to this document");
  if (actor.viaApiKey && doc.aiPolicy === "read_only") {
    throw forbidden("This document has aiPolicy=read_only; AI agents cannot attach files");
  }
  return storeFile(actor, file, { docId, projectId: doc.projectId });
}

/** Upload result for a single file (MCP / image insert). */
export async function uploadTaskFile(actor: Actor, taskRef: string | number, file: File) {
  const { id: taskId, projectId } = await taskIdFor(actor, taskRef, { edit: true });
  return storeFile(actor, file, { taskId, projectId });
}

export async function downloadAttachment(actor: Actor, id: number) {
  const file = await openAttachment(actor, id);
  const buf = Buffer.from(await new Response(file.body).arrayBuffer());
  return {
    id,
    filename: file.filename,
    mimeType: file.mimeType,
    size: file.size ?? buf.byteLength,
    contentBase64: buf.toString("base64"),
    url: `/api/v1/attachments/${id}`,
  };
}

async function loadAttachment(actor: Actor, id: number) {
  const [row] = await db.select().from(A).where(eq(A.id, id));
  if (!row) throw notFound("Attachment");
  if (row.taskId) {
    const task = await taskIdFor(actor, row.taskId);
    return { row, task, doc: null as null };
  }
  if (row.docId) {
    const { getDoc } = await import("./docs");
    const doc = await getDoc(actor, row.docId);
    return { row, task: null as null, doc };
  }
  throw notFound("Attachment");
}

export async function openAttachment(actor: Actor, id: number) {
  const { row } = await loadAttachment(actor, id);
  const file = await getObject(row.storageKey).catch(() => {
    throw notFound("File");
  });
  return { ...file, filename: row.filename, mimeType: row.mimeType ?? "application/octet-stream", size: file.size ?? row.size };
}

export async function deleteAttachment(actor: Actor, id: number) {
  const { row, task, doc } = await loadAttachment(actor, id);
  if (task) {
    await taskIdFor(actor, task.id, { edit: true });
    if (!isAdmin(actor) && row.uploaderId !== actor.user.id) {
      const role = await memberRole(task.projectId, actor.user.id);
      if (role !== "owner" && role !== "admin") throw forbidden("Only the uploader or project admins can delete this file");
    }
    await db.transaction(async (tx) => {
      await tx.delete(A).where(eq(A.id, id));
      await logChange(tx, actor, {
        entityType: "task",
        entityId: task.id,
        projectId: task.projectId,
        action: "attachment_removed",
        meta: { attachmentId: id, filename: row.filename },
      });
    });
  } else if (doc) {
    if (isProjectScopedKey(actor.apiKeyScope) && doc.scope !== "project") {
      throw forbidden("Project-scoped API keys cannot modify organization or department documents");
    }
    if (doc.scope === "project" && doc.projectId != null) {
      await assertCanEditContent(actor, doc.projectId);
    }
    if (actor.viaApiKey && doc.aiPolicy !== "editable") {
      throw forbidden("This document's aiPolicy blocks AI agents from deleting attachments");
    }
    if (!doc.canEdit && !isAdmin(actor) && row.uploaderId !== actor.user.id) {
      throw forbidden("You cannot delete this file");
    }
    await db.transaction(async (tx) => {
      await tx.delete(A).where(eq(A.id, id));
      await logChange(tx, actor, {
        entityType: "doc",
        entityId: doc.id,
        projectId: doc.projectId,
        action: "attachment_removed",
        meta: { attachmentId: id, filename: row.filename },
      });
    });
  }
  await deleteObject(row.storageKey).catch((err) => console.error("[attachments] failed to remove file", err));
}
