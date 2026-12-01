import "server-only";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { ApiError } from "../errors";
import { getTaskMeta, getTaskMetaForProject, getVisibleTaskMeta } from "../services/meta";
import { getProject } from "../services/projects";
import type { TaskDTO } from "../services/tasks";

/** Resolves a project key or id (and checks visibility). */
export async function projectId(actor: Actor, ref: string | number) {
  return (await getProject(actor, ref)).id;
}

/** Resolves `me`, a username or a numeric id; `null`/`"none"` clears the field. */
const MAX_PG_INT = 2_147_483_647;

export async function userId(actor: Actor, ref: string | number | null | undefined) {
  if (ref === undefined) return undefined;
  if (ref === null || ref === "none" || ref === "") return null;
  if (ref === "me") return actor.user.id;
  if (typeof ref === "number" || /^\d+$/.test(ref)) {
    const id = Number(ref);
    if (!Number.isSafeInteger(id) || id < 1 || id > MAX_PG_INT) {
      throw new ApiError("bad_request", `Invalid user id "${ref}"`);
    }
    return id;
  }
  const [u] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(sql`lower(${schema.users.username}) = lower(${ref.replace(/^@/, "")})`);
  if (!u) throw new ApiError("bad_request", `Unknown user "${ref}". Use list_users to find usernames.`);
  return u.id;
}

export async function requireUserId(actor: Actor, ref: string | number): Promise<number> {
  const id = await userId(actor, ref);
  if (typeof id !== "number" || id <= 0) {
    throw new ApiError("bad_request", "A valid user id or username is required");
  }
  return id;
}

type MetaKind = "statuses" | "types" | "priorities";

/** Resolves a status/type/priority by id, key or display name (optionally project-scoped). */
export async function metaId(
  kind: MetaKind,
  ref: string | number | null | undefined,
  opts?: { projectId?: number; visibleProjectIds?: number[] | null },
) {
  if (ref === undefined) return undefined;
  if (ref === null || ref === "none" || ref === "") return null;
  const meta =
    kind === "priorities"
      ? await getTaskMeta()
      : opts?.projectId !== undefined
        ? await getTaskMetaForProject(opts.projectId)
        : opts?.visibleProjectIds !== undefined
          ? await getVisibleTaskMeta(opts.visibleProjectIds)
          : await getTaskMeta();
  const items = meta[kind];
  const needle = String(ref).trim().toLowerCase();
  const hit = items.find((i) => String(i.id) === needle || i.key.toLowerCase() === needle || i.name.toLowerCase() === needle);
  if (!hit) {
    const label = { statuses: "status", types: "type", priorities: "priority" }[kind];
    throw new ApiError("bad_request", `Unknown ${label} "${ref}". Valid keys: ${items.map((i) => i.key).join(", ")}`);
  }
  return hit.id;
}

export async function userExists(id: number) {
  const [u] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, id));
  return !!u;
}

const person = (u: { username: string; displayName: string } | null) => (u ? `${u.displayName} (@${u.username})` : null);

/** Token-friendly task shape for lists. */
export function compactTask(t: TaskDTO) {
  return {
    key: t.key,
    title: t.title,
    project: t.project.key,
    parentId: t.parentId,
    parentKey: t.parent?.key ?? null,
    subtasks: t.subtasks,
    status: t.status.key,
    priority: t.priority?.key ?? null,
    type: t.type?.key ?? null,
    assignee: person(t.assignee),
    reviewer: person(t.reviewer),
    startDate: t.startDate,
    dueDate: t.dueDate,
    waitingSince: t.waitingSince,
    nextFollowUpDate: t.nextFollowUpDate,
    nextAction: t.nextAction,
    waitingOn: t.waitingOn,
    completionCriteria: t.completionCriteria,
    latestProgress: t.latestProgress,
    isOverdue: t.isOverdue,
    updatedAt: t.updatedAt,
  };
}

export function fullTask(t: TaskDTO) {
  return {
    ...compactTask(t),
    id: t.id,
    description: t.description,
    projectName: t.project.name,
    statusName: t.status.name,
    statusCategory: t.status.category,
    milestone: t.milestone?.name ?? null,
    creator: person(t.creator),
    parentId: t.parentId,
    estimateHours: t.estimateHours,
    customFields: t.customFields,
    completedAt: t.completedAt,
    createdAt: t.createdAt,
  };
}
