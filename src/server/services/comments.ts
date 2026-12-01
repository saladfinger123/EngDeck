import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { isAdmin, type Actor } from "../auth";
import { forbidden, notFound } from "../errors";
import { logChange, userSummaryColumns } from "./common";
import { notifyTaskComment } from "./notifications";
import { memberRole } from "./projects";
import { taskIdFor } from "./tasks";

const C = schema.comments;

export async function listComments(actor: Actor, taskRef: string | number) {
  const { id, projectId } = await taskIdFor(actor, taskRef);
  const [[project], role, rows] = await Promise.all([
    db.select({ status: schema.projects.status }).from(schema.projects).where(eq(schema.projects.id, projectId)),
    isAdmin(actor) ? Promise.resolve("admin" as const) : memberRole(projectId, actor.user.id),
    db
      .select({ comment: C, author: userSummaryColumns })
      .from(C)
      .leftJoin(schema.users, eq(schema.users.id, C.authorId))
      .where(and(eq(C.taskId, id), isNull(C.deletedAt)))
      .orderBy(asc(C.createdAt)),
  ]);
  const writable = project?.status === "active" && role !== null && role !== "viewer";
  return rows.map((r) => ({
    id: r.comment.id,
    taskId: r.comment.taskId,
    body: r.comment.body,
    viaAgent: r.comment.viaAgent,
    editedAt: r.comment.editedAt,
    createdAt: r.comment.createdAt,
    author: r.author,
    canEdit: writable && r.comment.authorId === actor.user.id,
    canDelete: writable && (r.comment.authorId === actor.user.id || isAdmin(actor)),
  }));
}

export type CommentDTO = Awaited<ReturnType<typeof listComments>>[number];

export const commentInput = z.object({ body: z.string().trim().min(1).max(20_000) });

export async function createComment(actor: Actor, taskRef: string | number, input: z.infer<typeof commentInput>) {
  const parsed = commentInput.parse(input);
  const { id, projectId } = await taskIdFor(actor, taskRef, { edit: true });
  const [row] = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(C)
      .values({ taskId: id, authorId: actor.user.id, body: parsed.body, viaAgent: actor.viaApiKey })
      .returning();
    await tx.update(schema.tasks).set({ updatedAt: new Date() }).where(eq(schema.tasks.id, id));
    await logChange(tx, actor, { entityType: "task", entityId: id, projectId, action: "commented", meta: { commentId: inserted[0].id } });
    await notifyTaskComment(tx, actor, id, input.body);
    return inserted;
  });
  return (await listComments(actor, id)).find((c) => c.id === row.id)!;
}

async function ownComment(actor: Actor, commentId: number) {
  const [row] = await db.select().from(C).where(and(eq(C.id, commentId), isNull(C.deletedAt)));
  if (!row) throw notFound("Comment");
  await taskIdFor(actor, row.taskId, { edit: true });
  return row;
}

export async function updateComment(actor: Actor, commentId: number, input: z.infer<typeof commentInput>) {
  const row = await ownComment(actor, commentId);
  if (row.authorId !== actor.user.id) throw forbidden("Only the author can edit this comment");
  await db.update(C).set({ body: input.body, editedAt: new Date() }).where(eq(C.id, commentId));
  return (await listComments(actor, row.taskId)).find((c) => c.id === commentId)!;
}

export async function deleteComment(actor: Actor, commentId: number) {
  const row = await ownComment(actor, commentId);
  if (row.authorId !== actor.user.id && !isAdmin(actor)) throw forbidden();
  await db.update(C).set({ deletedAt: new Date() }).where(eq(C.id, commentId));
}
