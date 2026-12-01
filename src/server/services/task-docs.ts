import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { ApiError, notFound } from "../errors";
import { logChange } from "./common";
import { getDoc } from "./docs";
import { visibleProjectIds } from "./projects";
import { taskIdFor } from "./tasks";

const TD = schema.taskDocs;
const D = schema.docs;

export async function listTaskDocs(actor: Actor, taskRef: string | number) {
  const { id } = await taskIdFor(actor, taskRef);
  const ids = await visibleProjectIds(actor);
  const rows = await db
    .select({ id: D.id, title: D.title, scope: D.scope, projectId: D.projectId, updatedAt: D.updatedAt, linkedAt: TD.createdAt })
    .from(TD)
    .innerJoin(D, eq(D.id, TD.docId))
    .where(and(eq(TD.taskId, id), isNull(D.deletedAt)))
    .orderBy(asc(TD.createdAt));
  return rows.filter((r) => r.scope !== "project" || !ids || (r.projectId != null && ids.includes(r.projectId)));
}

export type LinkedDoc = Awaited<ReturnType<typeof listTaskDocs>>[number];

export const linkDocInput = z.object({ docId: z.number().int().positive() });

export async function linkTaskDoc(actor: Actor, taskRef: string | number, docId: number) {
  const { id, projectId } = await taskIdFor(actor, taskRef, { edit: true });
  const doc = await getDoc(actor, docId);
  if (doc.scope === "project" && doc.projectId !== projectId) {
    throw new ApiError("bad_request", "Cannot link a document from another project");
  }
  const inserted = await db.insert(TD).values({ taskId: id, docId }).onConflictDoNothing().returning();
  if (inserted.length) {
    await logChange(db, actor, { entityType: "task", entityId: id, projectId, action: "doc_linked", meta: { docId, title: doc.title } });
  }
  return listTaskDocs(actor, id);
}

export async function unlinkTaskDoc(actor: Actor, taskRef: string | number, docId: number) {
  const { id, projectId } = await taskIdFor(actor, taskRef, { edit: true });
  const removed = await db
    .delete(TD)
    .where(and(eq(TD.taskId, id), eq(TD.docId, docId)))
    .returning();
  if (!removed.length) throw notFound("Link");
  const [doc] = await db.select({ title: D.title, scope: D.scope, projectId: D.projectId }).from(D).where(eq(D.id, docId));
  const ids = await visibleProjectIds(actor);
  const canSeeDocTitle =
    doc && (doc.scope !== "project" || doc.projectId === projectId || !ids || (doc.projectId != null && ids.includes(doc.projectId)));
  await logChange(db, actor, {
    entityType: "task",
    entityId: id,
    projectId,
    action: "doc_unlinked",
    meta: canSeeDocTitle ? { docId, title: doc.title } : { docId },
  });
}

export async function listDocTasks(actor: Actor, docId: number) {
  await getDoc(actor, docId);
  const ids = await visibleProjectIds(actor);
  if (ids && !ids.length) return [];
  const T = schema.tasks;
  const S = schema.taskStatuses;
  const rows = await db
    .select({
      id: T.id,
      number: T.number,
      title: T.title,
      projectKey: schema.projects.key,
      projectColor: schema.projects.color,
      status: { id: S.id, key: S.key, name: S.name, color: S.color, category: S.category, isSystem: S.isSystem },
    })
    .from(TD)
    .innerJoin(T, eq(T.id, TD.taskId))
    .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .innerJoin(S, eq(S.id, T.statusId))
    .where(and(eq(TD.docId, docId), isNull(T.deletedAt), ids ? inArray(T.projectId, ids) : sql`true`))
    .orderBy(desc(TD.createdAt));
  return rows.map(({ projectKey, number, ...r }) => ({ ...r, key: `${projectKey}-${number}` }));
}

export type DocTask = Awaited<ReturnType<typeof listDocTasks>>[number];
