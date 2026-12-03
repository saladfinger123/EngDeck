import "server-only";
import { and, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { DISCIPLINE_CODE_RE, DOC_STATUSES } from "@/lib/doc-engineering";
import type { Actor } from "../auth";
import { escapeLike } from "./common";
import { searchDocs } from "./docs";
import { listProjects, visibleProjectIds } from "./projects";
import { excerpt } from "./rich-text";
import { listTasks, listTasksQuery } from "./tasks";

const emptyToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const searchQuery = z.object({
  q: z.string().trim().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(50).default(8),
  project: z.preprocess(emptyToUndef, z.string().trim().max(40).optional()),
  discipline: z.preprocess(emptyToUndef, z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).optional()),
  docStatus: z.preprocess(emptyToUndef, z.enum(DOC_STATUSES).optional()),
  docNo: z.preprocess(emptyToUndef, z.string().trim().max(80).optional()),
});

async function resolveVisibleProjectId(actor: Actor, projectRef: string): Promise<number | null> {
  const where = /^\d+$/.test(projectRef)
    ? eq(schema.projects.id, Number(projectRef))
    : eq(schema.projects.key, projectRef.toUpperCase());
  const [row] = await db.select({ id: schema.projects.id }).from(schema.projects).where(where).limit(1);
  if (!row) return null;
  const visible = await visibleProjectIds(actor);
  if (visible && !visible.includes(row.id)) return null;
  return row.id;
}

/** Searches tasks (title, description, KEY-N, follow-ups), projects (name, key) and docs (title, body, docNo) the actor can see. */
export async function globalSearch(actor: Actor, query: z.infer<typeof searchQuery>) {
  const { q, limit, project, discipline, docStatus, docNo } = query;
  let projectId: number | undefined;
  if (project) {
    const resolved = await resolveVisibleProjectId(actor, project);
    if (resolved == null) {
      return { tasks: [], taskTotal: 0, projects: [], docs: [] };
    }
    projectId = resolved;
  }

  const [tasks, projects, docs] = await Promise.all([
    listTasks(
      actor,
      listTasksQuery.parse({ q, scope: "all", state: "all", project, discipline, pageSize: String(limit) }),
    ),
    projectId ? Promise.resolve([]) : listProjects(actor, { q, status: "all", sort: "recent", limit }),
    searchDocs(actor, q, limit, {
      projectId,
      discipline,
      docStatus,
      docNo,
      includeSuperseded: docStatus === "superseded",
    }),
  ]);

  const matchedByTask = new Map<number, { summary: string; excerpt: string | null; createdAt: Date }>();
  if (tasks.items.length > 0) {
    const like = `%${escapeLike(q)}%`;
    const taskIds = tasks.items.map((t) => t.id);
    const fuRows = await db
      .select({
        taskId: schema.taskFollowUps.taskId,
        summary: schema.taskFollowUps.summary,
        detail: schema.taskFollowUps.detail,
        createdAt: schema.taskFollowUps.createdAt,
      })
      .from(schema.taskFollowUps)
      .where(
        and(
          inArray(schema.taskFollowUps.taskId, taskIds),
          or(ilike(schema.taskFollowUps.summary, like), ilike(schema.taskFollowUps.detail, like)),
        ),
      )
      .orderBy(desc(schema.taskFollowUps.createdAt), desc(schema.taskFollowUps.id));

    for (const row of fuRows) {
      if (!matchedByTask.has(row.taskId)) {
        matchedByTask.set(row.taskId, {
          summary: row.summary,
          excerpt: row.detail ? excerpt(row.detail, 140) : null,
          createdAt: row.createdAt,
        });
      }
    }
  }

  return {
    tasks: tasks.items.map((t) => ({
      id: t.id,
      key: t.key,
      title: t.title,
      discipline: t.discipline,
      status: t.status,
      project: { key: t.project.key, name: t.project.name, color: t.project.color },
      assignee: t.assignee,
      matchedFollowUp: matchedByTask.get(t.id) ?? null,
    })),
    taskTotal: tasks.total,
    projects: projects.map((p) => ({ id: p.id, key: p.key, name: p.name, color: p.color, status: p.status })),
    docs: docs.map((d) => ({
      id: d.id,
      title: d.title,
      excerpt: d.excerpt,
      docNo: d.docNo,
      docType: d.docType,
      discipline: d.discipline,
      docStatus: d.docStatus,
      scope: d.scope,
      project: d.project,
      department: d.department,
      updatedAt: d.updatedAt,
    })),
  };
}

export type SearchResults = Awaited<ReturnType<typeof globalSearch>>;
