import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { extractMentionUsernames, formatCommentExcerpt } from "@/lib/comment-tokens";
import { isAdmin, type Actor } from "../auth";
import { forbidden, notFound } from "../errors";
import { logChange, userSummaryColumns } from "./common";
import { notifyTaskComment } from "./notifications";
import { memberRole } from "./projects";
import { taskIdFor } from "./tasks";

const C = schema.comments;
const CR = schema.commentReactions;

export type CommentReactionDTO = {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  users: Array<{ id: number; displayName: string }>;
};

export type CommentParentPreview = {
  id: number;
  authorName: string | null;
  excerpt: string;
  deleted: boolean;
};

async function loadCommentReactions(commentIds: number[], currentUserId: number): Promise<Map<number, CommentReactionDTO[]>> {
  const result = new Map<number, CommentReactionDTO[]>();
  if (!commentIds.length) return result;
  const rows = await db
    .select({
      commentId: CR.commentId,
      emoji: CR.emoji,
      userId: CR.userId,
      displayName: schema.users.displayName,
    })
    .from(CR)
    .innerJoin(schema.users, eq(schema.users.id, CR.userId))
    .where(inArray(CR.commentId, commentIds))
    .orderBy(asc(CR.createdAt));

  const byComment = new Map<number, Map<string, { count: number; reactedByMe: boolean; users: Array<{ id: number; displayName: string }> }>>();
  for (const r of rows) {
    let emojiMap = byComment.get(r.commentId);
    if (!emojiMap) {
      emojiMap = new Map();
      byComment.set(r.commentId, emojiMap);
    }
    let agg = emojiMap.get(r.emoji);
    if (!agg) {
      agg = { count: 0, reactedByMe: false, users: [] };
      emojiMap.set(r.emoji, agg);
    }
    agg.count++;
    if (r.userId === currentUserId) agg.reactedByMe = true;
    agg.users.push({ id: r.userId, displayName: r.displayName });
  }

  for (const [cid, emojiMap] of byComment) {
    result.set(
      cid,
      [...emojiMap.entries()].map(([emoji, agg]) => ({
        emoji,
        count: agg.count,
        reactedByMe: agg.reactedByMe,
        users: agg.users,
      })),
    );
  }
  return result;
}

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

  const activeById = new Map(rows.map((r) => [r.comment.id, r]));
  const missingParentIds = [
    ...new Set(
      rows
        .map((r) => r.comment.parentId)
        .filter((pid): pid is number => pid != null && !activeById.has(pid)),
    ),
  ];

  const deletedParentMap = new Map<number, CommentParentPreview>();
  if (missingParentIds.length) {
    const parentRows = await db
      .select({ id: C.id, authorName: schema.users.displayName })
      .from(C)
      .leftJoin(schema.users, eq(schema.users.id, C.authorId))
      .where(and(eq(C.taskId, id), inArray(C.id, missingParentIds)));
    for (const p of parentRows) {
      deletedParentMap.set(p.id, {
        id: p.id,
        authorName: p.authorName ?? null,
        excerpt: "",
        deleted: true,
      });
    }
  }

  const reactionsMap = await loadCommentReactions(
    rows.map((r) => r.comment.id),
    actor.user.id,
  );

  return rows.map((r) => {
    const pid = r.comment.parentId ?? null;
    let parentPreview: CommentParentPreview | null = null;
    if (pid != null) {
      const activeParent = activeById.get(pid);
      if (activeParent) {
        parentPreview = {
          id: pid,
          authorName: activeParent.author?.displayName ?? null,
          excerpt: formatCommentExcerpt(activeParent.comment.body, 90),
          deleted: false,
        };
      } else {
        parentPreview = deletedParentMap.get(pid) ?? {
          id: pid,
          authorName: null,
          excerpt: "",
          deleted: true,
        };
      }
    }
    return {
      id: r.comment.id,
      taskId: r.comment.taskId,
      parentId: pid,
      parentPreview,
      body: r.comment.body,
      viaAgent: r.comment.viaAgent,
      editedAt: r.comment.editedAt,
      createdAt: r.comment.createdAt,
      author: r.author,
      reactions: reactionsMap.get(r.comment.id) ?? [],
      canEdit: writable && r.comment.authorId === actor.user.id,
      canDelete: writable && (r.comment.authorId === actor.user.id || isAdmin(actor)),
    };
  });
}

export type CommentDTO = Awaited<ReturnType<typeof listComments>>[number];

export const commentInput = z.object({
  body: z.string().trim().min(1).max(20_000),
  parentId: z.number().int().positive().nullable().optional(),
});

export const commentUpdateInput = z.object({
  body: z.string().trim().min(1).max(20_000),
});

export const reactionInput = z.object({
  emoji: z.string().trim().min(1).max(16),
});

async function resolveProjectMentionedUserIds(body: string, projectId: number): Promise<number[]> {
  const usernames = extractMentionUsernames(body).map((u) => u.toLowerCase());
  if (!usernames.length) return [];
  const candidates = await db
    .select({ id: schema.users.id, role: schema.users.role })
    .from(schema.users)
    .where(
      and(
        eq(schema.users.isActive, true),
        sql`lower(${schema.users.username}) IN (${sql.join(
          usernames.map((u) => sql`${u}`),
          sql`, `,
        )})`,
      ),
    );
  if (!candidates.length) return [];
  const memberRows = await db
    .select({ userId: schema.projectMembers.userId })
    .from(schema.projectMembers)
    .where(
      and(
        eq(schema.projectMembers.projectId, projectId),
        inArray(
          schema.projectMembers.userId,
          candidates.map((c) => c.id),
        ),
      ),
    );
  const memberIds = new Set(memberRows.map((m) => m.userId));
  return candidates.filter((c) => c.role === "super_admin" || memberIds.has(c.id)).map((c) => c.id);
}

export async function createComment(actor: Actor, taskRef: string | number, input: z.infer<typeof commentInput>) {
  const parsed = commentInput.parse(input);
  const { id, projectId } = await taskIdFor(actor, taskRef, { edit: true });

  let replyAuthorId: number | null = null;
  if (parsed.parentId != null) {
    const [parent] = await db
      .select({ id: C.id, authorId: C.authorId })
      .from(C)
      .where(and(eq(C.id, parsed.parentId), eq(C.taskId, id), isNull(C.deletedAt)));
    if (!parent) throw notFound("Parent comment");
    replyAuthorId = parent.authorId ?? null;
  }

  const mentionedUserIds = await resolveProjectMentionedUserIds(parsed.body, projectId);

  const [row] = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(C)
      .values({
        taskId: id,
        parentId: parsed.parentId ?? null,
        authorId: actor.user.id,
        body: parsed.body,
        viaAgent: actor.viaApiKey,
      })
      .returning();
    await tx.update(schema.tasks).set({ updatedAt: new Date() }).where(eq(schema.tasks.id, id));
    await logChange(tx, actor, {
      entityType: "task",
      entityId: id,
      projectId,
      action: "commented",
      meta: { commentId: inserted[0].id, ...(parsed.parentId ? { parentId: parsed.parentId } : {}) },
    });
    await notifyTaskComment(tx, actor, id, parsed.body, {
      commentId: inserted[0].id,
      mentionedUserIds,
      replyAuthorId,
    });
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

export async function updateComment(actor: Actor, commentId: number, input: z.infer<typeof commentUpdateInput>) {
  const parsed = commentUpdateInput.parse(input);
  const row = await ownComment(actor, commentId);
  if (row.authorId !== actor.user.id) throw forbidden("Only the author can edit this comment");
  await db.update(C).set({ body: parsed.body, editedAt: new Date() }).where(eq(C.id, commentId));
  return (await listComments(actor, row.taskId)).find((c) => c.id === commentId)!;
}

export async function deleteComment(actor: Actor, commentId: number) {
  const row = await ownComment(actor, commentId);
  if (row.authorId !== actor.user.id && !isAdmin(actor)) throw forbidden();
  await db.update(C).set({ deletedAt: new Date() }).where(eq(C.id, commentId));
}

export async function toggleCommentReaction(actor: Actor, commentId: number, input: z.infer<typeof reactionInput>) {
  const parsed = reactionInput.parse(input);
  const [row] = await db.select({ id: C.id, taskId: C.taskId }).from(C).where(and(eq(C.id, commentId), isNull(C.deletedAt)));
  if (!row) throw notFound("Comment");
  await taskIdFor(actor, row.taskId, { edit: true });

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ commentId: CR.commentId })
      .from(CR)
      .where(and(eq(CR.commentId, commentId), eq(CR.userId, actor.user.id), eq(CR.emoji, parsed.emoji)));
    if (existing) {
      await tx
        .delete(CR)
        .where(and(eq(CR.commentId, commentId), eq(CR.userId, actor.user.id), eq(CR.emoji, parsed.emoji)));
    } else {
      await tx.insert(CR).values({
        commentId,
        userId: actor.user.id,
        emoji: parsed.emoji,
      });
    }
  });
  return (await loadCommentReactions([commentId], actor.user.id)).get(commentId) ?? [];
}
