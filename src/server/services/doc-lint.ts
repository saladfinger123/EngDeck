import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { DocStatus, DocType } from "@/lib/doc-engineering";
import {
  evaluateProjectDocLint,
  type DocLintCandidate,
  type DocLintOptions,
  type DocLintRef,
  type DocLintResult,
} from "@/lib/doc-lint";
import type { Actor } from "../auth";
import { getProject, visibleProjectIds } from "./projects";

const D = schema.docs;
const DL = schema.docLinks;
const TD = schema.taskDocs;

export type ProjectDocLintResponse = DocLintResult & {
  project: { id: number; key: string; name: string };
  schemaDocId: number | null;
  logDocId: number | null;
};

export async function lintProjectDocs(
  actor: Actor,
  projectRef: string | number,
  opts?: DocLintOptions,
): Promise<ProjectDocLintResponse> {
  const project = await getProject(actor, projectRef);
  const rows = await db
    .select({
      id: D.id,
      title: D.title,
      parentId: D.parentId,
      docNo: D.docNo,
      docType: D.docType,
      docStatus: D.docStatus,
      pinnedForAi: D.pinnedForAi,
      updatedAt: D.updatedAt,
      contentLength: sql<number>`coalesce(char_length(${D.contentText}), 0)`,
    })
    .from(D)
    .where(and(eq(D.projectId, project.id), eq(D.scope, "project"), isNull(D.deletedAt)))
    .orderBy(asc(D.sortOrder), asc(D.id));

  const docIds = rows.map((r) => r.id);
  const hasChildrenSet = new Set<number>(rows.map((r) => r.parentId).filter((p): p is number => p !== null));
  const taskCounts = new Map<number, number>();
  const incomingCounts = new Map<number, number>();
  const refsByFrom = new Map<number, DocLintRef[]>();

  if (docIds.length) {
    const visibleIds = await visibleProjectIds(actor);
    const [tdRows, inRows, outRows] = await Promise.all([
      db
        .select({ docId: TD.docId, n: sql<number>`count(*)::int` })
        .from(TD)
        .innerJoin(schema.tasks, eq(schema.tasks.id, TD.taskId))
        .where(and(inArray(TD.docId, docIds), isNull(schema.tasks.deletedAt)))
        .groupBy(TD.docId),
      db
        .select({ toDocId: DL.toDocId, n: sql<number>`count(*)::int` })
        .from(DL)
        .innerJoin(D, eq(D.id, DL.fromDocId))
        .where(and(inArray(DL.toDocId, docIds), isNull(D.deletedAt)))
        .groupBy(DL.toDocId),
      db
        .select({
          fromDocId: DL.fromDocId,
          toId: D.id,
          toScope: D.scope,
          toProjectId: D.projectId,
          toTitle: D.title,
          toStatus: D.docStatus,
          toDeletedAt: D.deletedAt,
        })
        .from(DL)
        .innerJoin(D, eq(D.id, DL.toDocId))
        .where(inArray(DL.fromDocId, docIds)),
    ]);

    for (const r of tdRows) taskCounts.set(r.docId, Number(r.n));
    for (const r of inRows) incomingCounts.set(r.toDocId, Number(r.n));
    for (const r of outRows) {
      if (r.toScope === "project" && visibleIds !== null && (r.toProjectId == null || !visibleIds.includes(r.toProjectId))) {
        continue;
      }
      const list = refsByFrom.get(r.fromDocId) ?? [];
      list.push({
        id: r.toId,
        title: r.toTitle,
        docStatus: r.toStatus as DocStatus | null,
        deletedAt: r.toDeletedAt,
      });
      refsByFrom.set(r.fromDocId, list);
    }
  }

  const candidates: DocLintCandidate[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    parentId: r.parentId,
    docNo: r.docNo,
    docType: r.docType as DocType | null,
    docStatus: r.docStatus as DocStatus | null,
    pinnedForAi: r.pinnedForAi,
    updatedAt: r.updatedAt,
    contentLength: Number(r.contentLength ?? 0),
    hasChildren: hasChildrenSet.has(r.id),
    linkedTaskCount: taskCounts.get(r.id) ?? 0,
    incomingLinkCount: incomingCounts.get(r.id) ?? 0,
    linkedDocRefs: refsByFrom.get(r.id) ?? [],
  }));

  const schemaDoc = rows.find((r) => r.title.trim() === "知识库巡检规则" || r.docNo === `${project.key}-SCHEMA-001`);
  const logDoc = rows.find((r) => r.title.trim() === "知识库维护与巡检日志" || r.docNo === `${project.key}-LOG-001`);
  const lint = evaluateProjectDocLint(candidates, opts);

  return {
    project: { id: project.id, key: project.key, name: project.name },
    schemaDocId: schemaDoc?.id ?? null,
    logDocId: logDoc?.id ?? null,
    ...lint,
  };
}
