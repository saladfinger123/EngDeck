import "server-only";
import { z } from "zod";
import type { Actor } from "../auth";
import { searchDocs } from "./docs";
import { listProjects } from "./projects";
import { listTasks, listTasksQuery } from "./tasks";

export const searchQuery = z.object({
  q: z.string().trim().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(50).default(8),
});

/** Searches tasks (title, description, KEY-N), projects (name, key) and docs (title, body) the actor can see. */
export async function globalSearch(actor: Actor, { q, limit }: z.infer<typeof searchQuery>) {
  const [tasks, projects, docs] = await Promise.all([
    listTasks(actor, listTasksQuery.parse({ q, scope: "all", state: "all", pageSize: String(limit) })),
    listProjects(actor, { q, status: "all", sort: "recent", limit }),
    searchDocs(actor, q, limit),
  ]);
  return {
    tasks: tasks.items.map((t) => ({
      id: t.id,
      key: t.key,
      title: t.title,
      status: t.status,
      project: { key: t.project.key, name: t.project.name, color: t.project.color },
      assignee: t.assignee,
    })),
    taskTotal: tasks.total,
    projects: projects.map((p) => ({ id: p.id, key: p.key, name: p.name, color: p.color, status: p.status })),
    docs: docs.map((d) => ({
      id: d.id,
      title: d.title,
      excerpt: d.excerpt,
      scope: d.scope,
      project: d.project,
      department: d.department,
      updatedAt: d.updatedAt,
    })),
  };
}

export type SearchResults = Awaited<ReturnType<typeof globalSearch>>;
