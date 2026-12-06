import "server-only";
import { cache } from "react";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db, schema, type Tx } from "@/db";
import type { FieldChange, ProjectWorkflowRules, SourceRef } from "@/db/schema";
import { DISCIPLINE_CODE_RE } from "@/lib/doc-engineering";
import { markdownToHtml, sanitizeLinkHref } from "@/lib/markdown";
import { buildLatestProgressPatch, normalizeLatestProgressSummary } from "@/lib/task-progress";
import { isAdmin, type Actor } from "../auth";
import { ApiError, notFound } from "../errors";
import { escapeLike, isoDate, logChange, pageParams, type DbOrTx } from "./common";
import { assertValidDisciplineCode } from "./disciplines";
import { getDoc } from "./docs";
import { notifyTaskPeople } from "./notifications";
import { assertCanEditContent, assertCanView, memberRole, visibleProjectIds } from "./projects";
import { bulkUpdateTasksInput, exceedsTaskDepth, MAX_TASK_DEPTH } from "../task-excel-utils";

const assignee = alias(schema.users, "assignee");
const reviewer = alias(schema.users, "reviewer");
const creator = alias(schema.users, "creator");
const parentTask = alias(schema.tasks, "parent_task");
const T = schema.tasks;
const S = schema.taskStatuses;
const CLOSED = ["done", "cancelled"] as const;

const taskSelection = {
  task: T,
  project: { id: schema.projects.id, key: schema.projects.key, name: schema.projects.name, color: schema.projects.color, status: schema.projects.status },
  status: { id: S.id, key: S.key, name: S.name, color: S.color, category: S.category, isSystem: S.isSystem },
  type: {
    id: schema.taskTypes.id,
    key: schema.taskTypes.key,
    name: schema.taskTypes.name,
    color: schema.taskTypes.color,
    isSystem: schema.taskTypes.isSystem,
  },
  priority: {
    id: schema.taskPriorities.id,
    key: schema.taskPriorities.key,
    name: schema.taskPriorities.name,
    color: schema.taskPriorities.color,
    level: schema.taskPriorities.level,
    isSystem: schema.taskPriorities.isSystem,
  },
  milestone: { id: schema.milestones.id, name: schema.milestones.name },
  externalParty: {
    id: schema.externalParties.id,
    name: schema.externalParties.name,
    shortCode: schema.externalParties.shortCode,
    company: schema.externalParties.company,
  },
  parent: { id: parentTask.id, number: parentTask.number, title: parentTask.title },
  assignee: { id: assignee.id, username: assignee.username, displayName: assignee.displayName, avatarColor: assignee.avatarColor },
  reviewer: { id: reviewer.id, username: reviewer.username, displayName: reviewer.displayName, avatarColor: reviewer.avatarColor },
  creator: { id: creator.id, username: creator.username, displayName: creator.displayName, avatarColor: creator.avatarColor },
};

export function baseQuery() {
  return db
    .select(taskSelection)
    .from(T)
    .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .innerJoin(S, eq(S.id, T.statusId))
    .leftJoin(schema.taskTypes, eq(schema.taskTypes.id, T.typeId))
    .leftJoin(schema.taskPriorities, eq(schema.taskPriorities.id, T.priorityId))
    .leftJoin(schema.milestones, eq(schema.milestones.id, T.milestoneId))
    .leftJoin(schema.externalParties, eq(schema.externalParties.id, T.externalPartyId))
    .leftJoin(parentTask, eq(parentTask.id, T.parentId))
    .leftJoin(assignee, eq(assignee.id, T.assigneeId))
    .leftJoin(reviewer, eq(reviewer.id, T.reviewerId))
    .leftJoin(creator, eq(creator.id, T.creatorId));
}

type Row = Awaited<ReturnType<typeof baseQuery>>[number];

export type SubtaskStats = { total: number; done: number; overdue: number };

export type DependencyRiskReasonCode =
  | "predecessor_overdue"
  | "predecessor_after_due"
  | "predecessor_after_start";

export type DependencyRiskReason = {
  key: string;
  title: string;
  reason: DependencyRiskReasonCode;
  dueDate: string | null;
};

export type DependencyRisk = {
  atRisk: boolean;
  reasons: DependencyRiskReason[];
};

export type DependencyRiskPredecessor = {
  key: string;
  title: string;
  dueDate: string | null;
  statusCategory: string;
};

export function computeDependencyRisk(
  task: { startDate?: string | null; dueDate?: string | null; statusCategory?: string | null },
  blockingPredecessors: DependencyRiskPredecessor[],
  today: string = isoDate(),
): DependencyRisk | null {
  if (task.statusCategory && (CLOSED as readonly string[]).includes(task.statusCategory)) {
    return null;
  }
  const reasons: DependencyRiskReason[] = [];
  for (const pred of blockingPredecessors) {
    if ((CLOSED as readonly string[]).includes(pred.statusCategory)) continue;
    if (!pred.dueDate) continue;
    if (pred.dueDate < today) {
      reasons.push({ key: pred.key, title: pred.title, reason: "predecessor_overdue", dueDate: pred.dueDate });
    } else if (task.dueDate && pred.dueDate > task.dueDate) {
      reasons.push({ key: pred.key, title: pred.title, reason: "predecessor_after_due", dueDate: pred.dueDate });
    } else if (task.startDate && pred.dueDate > task.startDate) {
      reasons.push({ key: pred.key, title: pred.title, reason: "predecessor_after_start", dueDate: pred.dueDate });
    }
  }
  if (!reasons.length) return null;
  return { atRisk: true, reasons };
}

export async function dependencyRiskMap(
  items: Array<{ id: number; startDate: string | null; dueDate: string | null; statusCategory: string }>,
  today: string = isoDate(),
): Promise<Map<number, DependencyRisk | null>> {
  const out = new Map<number, DependencyRisk | null>();
  const openItems = items.filter((t) => !(CLOSED as readonly string[]).includes(t.statusCategory));
  if (!openItems.length) return out;
  const openIds = [...new Set(openItems.map((t) => t.id))];
  const predAlias = alias(T, "dep_pred");
  const predProj = alias(schema.projects, "dep_pred_proj");
  const predStatus = alias(S, "dep_pred_status");
  const rows = await db
    .select({
      taskId: schema.taskDependencies.taskId,
      predNumber: predAlias.number,
      predTitle: predAlias.title,
      predDueDate: predAlias.dueDate,
      predProjectKey: predProj.key,
      predStatusCategory: predStatus.category,
    })
    .from(schema.taskDependencies)
    .innerJoin(predAlias, eq(predAlias.id, schema.taskDependencies.dependsOnId))
    .innerJoin(predProj, eq(predProj.id, predAlias.projectId))
    .innerJoin(predStatus, eq(predStatus.id, predAlias.statusId))
    .where(
      and(
        inArray(schema.taskDependencies.taskId, openIds),
        eq(schema.taskDependencies.type, "blocks"),
        isNull(predAlias.deletedAt),
        notInArray(predStatus.category, [...CLOSED]),
      ),
    );
  const byTask = new Map<number, DependencyRiskPredecessor[]>();
  for (const r of rows) {
    const list = byTask.get(r.taskId) ?? [];
    list.push({
      key: `${r.predProjectKey}-${r.predNumber}`,
      title: r.predTitle,
      dueDate: r.predDueDate,
      statusCategory: r.predStatusCategory,
    });
    byTask.set(r.taskId, list);
  }
  for (const item of openItems) {
    const preds = byTask.get(item.id);
    if (preds?.length) {
      out.set(item.id, computeDependencyRisk(item, preds, today));
    }
  }
  return out;
}

export type WorkflowGateCheckContext = {
  beforeCategory: string;
  targetCategory: string;
  workflowRules: ProjectWorkflowRules | null | undefined;
  reviewerId: number | null;
  hasEvidence: boolean;
  typeKey: string | null;
  customFields: Record<string, unknown> | null | undefined;
};

function isNonEmptyFieldValue(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === "string") return val.trim().length > 0;
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

export function evaluateWorkflowGates(ctx: WorkflowGateCheckContext): void {
  const rules = ctx.workflowRules;
  if (!rules || ctx.beforeCategory === ctx.targetCategory) return;

  if (ctx.targetCategory === "review") {
    if (rules.requireReviewerOnReview && !ctx.reviewerId) {
      throw new ApiError("validation_failed", "A reviewer is required before moving this task to review", {
        code: "workflow_gate_reviewer_required",
      });
    }
    if (rules.requireEvidenceOnReview && !ctx.hasEvidence) {
      throw new ApiError(
        "validation_failed",
        "Evidence (attachment, linked document, closure or follow-up) is required before moving this task to review",
        { code: "workflow_gate_evidence_required" },
      );
    }
  }

  if (ctx.targetCategory === "review" || ctx.targetCategory === "done") {
    const map = rules.requiredCustomFieldsByType;
    if (map) {
      const requiredKeys = new Set<string>([
        ...(ctx.typeKey ? (map[ctx.typeKey] ?? []) : []),
        ...(map["*"] ?? []),
      ]);
      if (requiredKeys.size > 0) {
        const cf = ctx.customFields ?? {};
        const missing = [...requiredKeys].filter((k) => !isNonEmptyFieldValue(cf[k]));
        if (missing.length > 0) {
          throw new ApiError(
            "validation_failed",
            `Missing required custom fields: ${missing.join(", ")}`,
            { code: "workflow_gate_custom_field_required", missingFields: missing },
          );
        }
      }
    }
  }
}

export async function subtaskStatsMap(parentIds: number[], today = isoDate()): Promise<Map<number, SubtaskStats>> {
  const ids = [...new Set(parentIds.filter((v) => Number.isInteger(v) && v > 0))];
  const out = new Map<number, SubtaskStats>();
  if (!ids.length) return out;
  const rows = await db
    .select({
      parentId: T.parentId,
      total: sql<number>`count(*)::int`,
      done: sql<number>`count(*) filter (where ${S.category} in ('done', 'cancelled'))::int`,
      overdue: sql<number>`count(*) filter (where ${S.category} not in ('done', 'cancelled') and ${T.dueDate} < ${today})::int`,
    })
    .from(T)
    .innerJoin(S, eq(S.id, T.statusId))
    .where(and(inArray(T.parentId, ids), isNull(T.deletedAt)))
    .groupBy(T.parentId);
  for (const r of rows) {
    if (r.parentId != null) {
      out.set(r.parentId, { total: Number(r.total), done: Number(r.done), overdue: Number(r.overdue) });
    }
  }
  return out;
}

export function toDTO(r: Row, subtasks: SubtaskStats | null = null, dependencyRisk: DependencyRisk | null = null) {
  const { task } = r;
  const isClosed = (CLOSED as readonly string[]).includes(r.status.category);
  return {
    id: task.id,
    key: `${r.project.key}-${task.number}`,
    number: task.number,
    title: task.title,
    description: task.description,
    discipline: task.discipline ?? null,
    sourceRef: (task.sourceRef as SourceRef | null) ?? null,
    project: r.project,
    status: r.status,
    type: r.type,
    priority: r.priority,
    milestone: r.milestone,
    assignee: r.assignee,
    reviewer: r.reviewer,
    creator: r.creator,
    parentId: task.parentId,
    parent: r.parent ? { id: r.parent.id, key: `${r.project.key}-${r.parent.number}`, title: r.parent.title } : null,
    subtasks,
    startDate: task.startDate,
    dueDate: task.dueDate,
    waitingSince: task.waitingSince,
    nextFollowUpDate: task.nextFollowUpDate,
    nextAction: task.nextAction,
    waitingOn: task.waitingOn,
    externalPartyId: task.externalPartyId ?? null,
    externalParty: r.externalParty ?? null,
    completionCriteria: task.completionCriteria,
    latestProgress: task.latestProgressSummary && task.latestProgressAt
      ? { summary: task.latestProgressSummary, createdAt: task.latestProgressAt }
      : null,
    estimateHours: task.estimateHours == null ? null : Number(task.estimateHours),
    customFields: task.customFields,
    isOverdue: !isClosed && !!task.dueDate && task.dueDate < isoDate(),
    dependencyRisk,
    completedAt: task.completedAt,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

export type TaskDTO = ReturnType<typeof toDTO>;

const csvInts = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0) : undefined));

const emptyToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const listTasksQuery = z.object({
  scope: z.enum(["assigned", "created", "reviewing", "all"]).default("all"),
  q: z.preprocess(emptyToUndef, z.string().trim().optional()),
  project: z.preprocess(emptyToUndef, z.string().trim().optional()),
  discipline: z.preprocess(emptyToUndef, z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).optional()),
  externalPartyId: z.coerce.number().int().positive().optional(),
  status: csvInts,
  type: csvInts,
  priority: csvInts,
  assignee: z.union([z.literal("none"), z.coerce.number().int()]).optional(),
  state: z.enum(["open", "closed", "all"]).default("open"),
  due: z.enum(["overdue", "week", "none"]).optional(),
  followUp: z.enum(["due", "overdue", "today", "week", "none"]).optional(),
  waiting: z.enum(["true", "false"]).optional(),
  level: z.enum(["all", "top", "sub"]).default("all"),
  parent: z.string().trim().optional(),
  sort: z.enum(["updated", "created", "due", "followUp", "priority", "key"]).default("updated"),
  order: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().optional(),
  pageSize: z.coerce.number().int().optional(),
});

export type ListTasksQuery = z.infer<typeof listTasksQuery>;

export async function buildListTasksWhere(actor: Actor, query: ListTasksQuery): Promise<SQL[] | null> {
  const where: SQL[] = [isNull(T.deletedAt)];
  const visible = await visibleProjectIds(actor);
  if (visible) {
    if (visible.length === 0) return null;
    where.push(inArray(T.projectId, visible));
  }
  const me = actor.user.id;
  if (query.scope === "assigned") where.push(eq(T.assigneeId, me));
  if (query.scope === "created") where.push(eq(T.creatorId, me));
  if (query.scope === "reviewing") where.push(eq(T.reviewerId, me));

  if (query.project) {
    where.push(
      /^\d+$/.test(query.project) ? eq(T.projectId, Number(query.project)) : eq(schema.projects.key, query.project.toUpperCase()),
    );
  } else {
    where.push(eq(schema.projects.status, "active"));
  }
  if (query.discipline) {
    where.push(eq(T.discipline, query.discipline));
  }
  if (query.externalPartyId) {
    where.push(eq(T.externalPartyId, query.externalPartyId));
  }
  if (query.q) {
    const m = query.q.match(/^([A-Za-z][A-Za-z0-9]*)-(\d+)$/);
    const like = `%${escapeLike(query.q)}%`;
    const followUpExists = sql`exists (select 1 from ${schema.taskFollowUps} f where f.task_id = ${T.id} and (f.summary ilike ${like} or f.detail ilike ${like}))`;
    where.push(
      m
        ? or(
            and(eq(schema.projects.key, m[1].toUpperCase()), eq(T.number, Number(m[2]))),
            ilike(T.title, like),
            ilike(T.description, like),
            followUpExists,
          )!
        : or(ilike(T.title, like), ilike(T.description, like), followUpExists)!,
    );
  }
  if (query.status?.length) where.push(inArray(T.statusId, query.status));
  else if (query.state === "open") where.push(notInArray(S.category, [...CLOSED]));
  else if (query.state === "closed") where.push(inArray(S.category, [...CLOSED]));
  if (query.type?.length) where.push(inArray(T.typeId, query.type));
  if (query.priority?.length) where.push(inArray(T.priorityId, query.priority));
  if (query.assignee === "none") where.push(isNull(T.assigneeId));
  else if (typeof query.assignee === "number") where.push(eq(T.assigneeId, query.assignee));
  if (query.due === "overdue") where.push(lt(T.dueDate, isoDate()), notInArray(S.category, [...CLOSED]));
  if (query.due === "week") where.push(gte(T.dueDate, isoDate()), lte(T.dueDate, isoDate(7)));
  if (query.due === "none") where.push(isNull(T.dueDate));
  if (query.followUp === "due") where.push(isNotNull(T.nextFollowUpDate), lte(T.nextFollowUpDate, isoDate()), notInArray(S.category, [...CLOSED]));
  if (query.followUp === "overdue") where.push(lt(T.nextFollowUpDate, isoDate()), notInArray(S.category, [...CLOSED]));
  if (query.followUp === "today") where.push(eq(T.nextFollowUpDate, isoDate()), notInArray(S.category, [...CLOSED]));
  if (query.followUp === "week") where.push(gte(T.nextFollowUpDate, isoDate()), lte(T.nextFollowUpDate, isoDate(7)), notInArray(S.category, [...CLOSED]));
  if (query.followUp === "none") where.push(isNull(T.nextFollowUpDate));
  if (query.waiting === "true") where.push(or(isNotNull(T.externalPartyId), sql`(${T.waitingOn} is not null and trim(${T.waitingOn}) <> '')`, isNotNull(T.waitingSince))!);
  if (query.waiting === "false") where.push(and(isNull(T.externalPartyId), sql`(${T.waitingOn} is null or trim(${T.waitingOn}) = '')`, isNull(T.waitingSince))!);
  if (query.level === "top") where.push(isNull(T.parentId));
  else if (query.level === "sub") where.push(isNotNull(T.parentId));
  if (query.parent) {
    try {
      const parentId = await resolveTaskId(query.parent);
      where.push(eq(T.parentId, parentId));
    } catch {
      return null;
    }
  }
  return where;
}

function buildListTasksOrderBy(query: ListTasksQuery) {
  const dir = query.order ?? (query.sort === "due" || query.sort === "followUp" || query.sort === "key" ? "asc" : "desc");
  const by = dir === "asc" ? asc : desc;
  const dueOrder = dir === "asc" ? sql`${T.dueDate} asc nulls last` : sql`${T.dueDate} desc nulls last`;
  const followUpOrder = dir === "asc"
    ? sql`case when ${S.category} in ('done', 'cancelled') then null else ${T.nextFollowUpDate} end asc nulls last`
    : sql`case when ${S.category} in ('done', 'cancelled') then null else ${T.nextFollowUpDate} end desc nulls last`;
  const priorityOrder =
    dir === "asc"
      ? sql`${schema.taskPriorities.level} asc nulls last`
      : sql`${schema.taskPriorities.level} desc nulls last`;
  return query.sort === "due"
    ? [dueOrder, desc(T.id)]
    : query.sort === "followUp"
      ? [followUpOrder, desc(T.id)]
      : query.sort === "priority"
        ? [priorityOrder, desc(T.updatedAt)]
        : query.sort === "created"
          ? [by(T.createdAt)]
          : query.sort === "key"
            ? [by(schema.projects.key), by(T.number)]
            : [by(T.updatedAt)];
}

export async function listTasks(
  actor: Actor,
  query: ListTasksQuery,
  options?: { unpaginated?: boolean; maxLimit?: number; includeSubtaskStats?: boolean },
) {
  const { limit, offset, page, pageSize } = pageParams(query.page, query.pageSize);
  const where = await buildListTasksWhere(actor, query);
  if (!where) return { items: [], total: 0, page, pageSize };
  const orderBy = buildListTasksOrderBy(query);
  const effectiveLimit = options?.maxLimit ?? (options?.unpaginated ? 2147483647 : limit);
  const effectiveOffset = options?.maxLimit !== undefined || options?.unpaginated ? 0 : offset;

  const [rows, [{ total }]] = await Promise.all([
    baseQuery()
      .where(and(...where))
      .orderBy(...orderBy)
      .limit(effectiveLimit)
      .offset(effectiveOffset),
    db
      .select({ total: count() })
      .from(T)
      .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
      .innerJoin(S, eq(S.id, T.statusId))
      .leftJoin(schema.taskPriorities, eq(schema.taskPriorities.id, T.priorityId))
      .where(and(...where)),
  ]);
  const [stats, risks] = await Promise.all([
    options?.includeSubtaskStats === false ? Promise.resolve(new Map<number, SubtaskStats>()) : subtaskStatsMap(rows.map((r) => r.task.id)),
    dependencyRiskMap(rows.map((r) => ({ id: r.task.id, startDate: r.task.startDate, dueDate: r.task.dueDate, statusCategory: r.status.category }))),
  ]);
  return { items: rows.map((r) => toDTO(r, stats.get(r.task.id) ?? null, risks.get(r.task.id) ?? null)), total, page, pageSize };
}

const taskFacetSelection = {
  task: {
    id: T.id,
    number: T.number,
    title: T.title,
    discipline: T.discipline,
    sourceRef: T.sourceRef,
    parentId: T.parentId,
    startDate: T.startDate,
    dueDate: T.dueDate,
    waitingSince: T.waitingSince,
    nextFollowUpDate: T.nextFollowUpDate,
    externalPartyId: T.externalPartyId,
    customFields: T.customFields,
    completedAt: T.completedAt,
    createdAt: T.createdAt,
    updatedAt: T.updatedAt,
  },
  project: taskSelection.project,
  status: taskSelection.status,
  type: taskSelection.type,
  priority: taskSelection.priority,
  milestone: taskSelection.milestone,
  externalParty: taskSelection.externalParty,
  parent: taskSelection.parent,
  assignee: taskSelection.assignee,
  reviewer: taskSelection.reviewer,
};

/** Lean task rows for header facets and in-memory header filtering (omits heavy text columns and creator join). */
export async function listTaskFacetRows(actor: Actor, query: ListTasksQuery): Promise<TaskDTO[]> {
  const where = await buildListTasksWhere(actor, query);
  if (!where) return [];
  const orderBy = buildListTasksOrderBy(query);
  const rows = await db
    .select(taskFacetSelection)
    .from(T)
    .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .innerJoin(S, eq(S.id, T.statusId))
    .leftJoin(schema.taskTypes, eq(schema.taskTypes.id, T.typeId))
    .leftJoin(schema.taskPriorities, eq(schema.taskPriorities.id, T.priorityId))
    .leftJoin(schema.milestones, eq(schema.milestones.id, T.milestoneId))
    .leftJoin(schema.externalParties, eq(schema.externalParties.id, T.externalPartyId))
    .leftJoin(parentTask, eq(parentTask.id, T.parentId))
    .leftJoin(assignee, eq(assignee.id, T.assigneeId))
    .leftJoin(reviewer, eq(reviewer.id, T.reviewerId))
    .where(and(...where))
    .orderBy(...orderBy);
  const today = isoDate();
  return rows.map((r): TaskDTO => {
    const { task } = r;
    const isClosed = (CLOSED as readonly string[]).includes(r.status.category);
    return {
      id: task.id,
      key: `${r.project.key}-${task.number}`,
      number: task.number,
      title: task.title,
      description: null,
      discipline: task.discipline ?? null,
      sourceRef: (task.sourceRef as SourceRef | null) ?? null,
      project: r.project,
      status: r.status,
      type: r.type,
      priority: r.priority,
      milestone: r.milestone,
      assignee: r.assignee,
      reviewer: r.reviewer,
      creator: null,
      parentId: task.parentId,
      parent: r.parent ? { id: r.parent.id, key: `${r.project.key}-${r.parent.number}`, title: r.parent.title } : null,
      subtasks: null,
      startDate: task.startDate,
      dueDate: task.dueDate,
      waitingSince: task.waitingSince,
      nextFollowUpDate: task.nextFollowUpDate,
      nextAction: null,
      waitingOn: null,
      externalPartyId: task.externalPartyId ?? null,
      externalParty: r.externalParty ?? null,
      completionCriteria: null,
      latestProgress: null,
      estimateHours: null,
      customFields: task.customFields,
      isOverdue: !isClosed && !!task.dueDate && task.dueDate < today,
      dependencyRisk: null,
      completedAt: task.completedAt,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    };
  });
}

/** Fetches full TaskDTOs for an ordered list of task ids visible to the actor. */
export async function listTasksByIds(actor: Actor, ids: number[]): Promise<TaskDTO[]> {
  if (!ids.length) return [];
  const visible = await visibleProjectIds(actor);
  if (visible && visible.length === 0) return [];
  const where: SQL[] = [isNull(T.deletedAt), inArray(T.id, ids)];
  if (visible) where.push(inArray(T.projectId, visible));
  const rows = await baseQuery().where(and(...where));
  const [stats, risks] = await Promise.all([
    subtaskStatsMap(rows.map((r) => r.task.id)),
    dependencyRiskMap(rows.map((r) => ({ id: r.task.id, startDate: r.task.startDate, dueDate: r.task.dueDate, statusCategory: r.status.category }))),
  ]);
  const byId = new Map(rows.map((r) => [r.task.id, toDTO(r, stats.get(r.task.id) ?? null, risks.get(r.task.id) ?? null)]));
  return ids.map((id) => byId.get(id)).filter((t): t is TaskDTO => t !== undefined);
}

/** Resolves `PJ-12` or a numeric id. */
async function resolveTaskId(ref: string | number) {
  if (typeof ref === "number" || /^\d+$/.test(ref)) return Number(ref);
  const m = String(ref).match(/^([A-Za-z][A-Za-z0-9]*)-(\d+)$/);
  if (!m) throw notFound("Task");
  const [row] = await db
    .select({ id: T.id })
    .from(T)
    .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .where(and(eq(schema.projects.key, m[1].toUpperCase()), eq(T.number, Number(m[2])), isNull(T.deletedAt)));
  if (!row) throw notFound("Task");
  return row.id;
}

export async function loadTask(actor: Actor, ref: string | number) {
  const id = await resolveTaskId(ref);
  const [row] = await baseQuery().where(and(eq(T.id, id), isNull(T.deletedAt)));
  if (!row) throw notFound("Task");
  await assertCanView(actor, row.project.id);
  const role = isAdmin(actor) ? "admin" : await memberRole(row.project.id, actor.user.id);
  const [stats, risks] = await Promise.all([
    subtaskStatsMap([row.task.id]),
    dependencyRiskMap([{ id: row.task.id, startDate: row.task.startDate, dueDate: row.task.dueDate, statusCategory: row.status.category }]),
  ]);
  return {
    ...toDTO(row, stats.get(row.task.id) ?? null, risks.get(row.task.id) ?? null),
    canEdit: role != null && role !== "viewer",
  };
}

export const getTask = cache(loadTask);

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD").nullish();
const optId = z.number().int().positive().nullish();

const evidenceInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("doc"), id: z.number().int().positive(), label: z.string().max(300).optional() }),
  z.object({ kind: z.literal("attachment"), id: z.number().int().positive(), label: z.string().max(300).optional() }),
  z.object({ kind: z.literal("url"), url: z.url().max(2048), label: z.string().trim().max(300).optional() }),
]);

export const closureInput = z.object({
  result: z.string().trim().min(1).max(20_000),
  evidence: z.array(evidenceInput).max(20).default([]),
});

export type ClosureInput = z.input<typeof closureInput>;

async function normalizeClosureEvidence(actor: Actor, taskId: number, input: z.infer<typeof closureInput>) {
  const evidence: schema.ClosureEvidence[] = [];
  const seen = new Set<string>();
  for (const item of input.evidence) {
    const identity = item.kind === "url" ? `url:${item.url}` : `${item.kind}:${item.id}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    if (item.kind === "url") {
      const url = new URL(item.url);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
        throw new ApiError("validation_failed", "Evidence URL must be HTTP(S) without credentials");
      }
      evidence.push({ kind: "url", url: url.toString(), label: item.label || url.hostname });
    } else if (item.kind === "attachment") {
      const [file] = await db.select({ filename: schema.attachments.filename })
        .from(schema.attachments)
        .where(and(eq(schema.attachments.id, item.id), eq(schema.attachments.taskId, taskId)));
      if (!file) throw new ApiError("validation_failed", "Evidence attachment must belong to this task");
      evidence.push({ kind: "attachment", id: item.id, label: file.filename });
    } else {
      const [link] = await db.select({ id: schema.taskDocs.docId }).from(schema.taskDocs)
        .where(and(eq(schema.taskDocs.taskId, taskId), eq(schema.taskDocs.docId, item.id)));
      if (!link) throw new ApiError("validation_failed", "Evidence document must be linked to this task");
      const doc = await getDoc(actor, item.id);
      evidence.push({ kind: "doc", id: item.id, label: doc.title });
    }
  }
  return evidence;
}

function requireClosure(category: string, closure: unknown) {
  if ((category === "done" || category === "cancelled") && !closure) {
    throw new ApiError("validation_failed", category === "done" ? "Completion result is required" : "Cancellation reason is required");
  }
}

export const sourceRefInput = z.object({
  kind: z.enum(["email", "meeting", "rfq", "document", "other"]),
  subject: z.string().trim().max(300).optional(),
  sender: z.string().trim().max(200).optional(),
  date: z.string().trim().max(40).optional(),
  ref: z.string().trim().max(200).optional(),
  url: z
    .string()
    .trim()
    .max(2048)
    .refine((v) => {
      const safe = sanitizeLinkHref(v);
      return safe !== null && !safe.startsWith("#");
    }, "Invalid sourceRef URL")
    .optional(),
});

export function assertExpectedUpdatedAt(actual: Date, expectedIso: string): void {
  const expectedMs = Date.parse(expectedIso);
  if (!Number.isFinite(expectedMs) || Math.abs(actual.getTime() - expectedMs) >= 1) {
    throw new ApiError("conflict", "This task has changed. Reload it and try again.");
  }
}

function isUniqueViolation(err: unknown): boolean {
  let cur: unknown = err;
  for (let i = 0; i < 5 && cur && typeof cur === "object"; i++) {
    if ((cur as { code?: unknown }).code === "23505") return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}

const taskFields = {
  title: z.string().trim().min(1).max(500),
  description: z.string().max(100_000).nullish(),
  descriptionFormat: z.enum(["html", "markdown"]).optional(),
  discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullish(),
  sourceRef: sourceRefInput.nullish(),
  statusId: z.number().int().positive(),
  typeId: optId,
  priorityId: optId,
  assigneeId: optId,
  reviewerId: optId,
  milestoneId: optId,
  parentId: optId,
  startDate: dateStr,
  dueDate: dateStr,
  waitingSince: dateStr,
  nextFollowUpDate: dateStr,
  nextAction: z.string().trim().max(500).nullish(),
  waitingOn: z.string().trim().max(200).nullish(),
  externalPartyId: optId,
  completionCriteria: z.string().trim().max(20_000).nullish(),
  latestProgressSummary: z.string().trim().max(500).nullish(),
  estimateHours: z.number().min(0).max(100_000).nullish(),
};

const createTaskBase = z.object({
  ...taskFields,
  projectId: z.number().int().positive(),
  statusId: taskFields.statusId.optional(),
  closure: closureInput.optional(),
  idempotencyKey: z.string().trim().min(1).max(128).nullish(),
});
export const createSubtaskInput = createTaskBase.omit({ projectId: true, parentId: true });
export const createTaskInput = createTaskBase.refine((v) => !v.startDate || !v.dueDate || v.startDate <= v.dueDate, {
  message: "Start date must be on or before due date",
  path: ["dueDate"],
});

export const updateTaskInput = z
  .object({
    ...taskFields,
    closure: closureInput,
    expectedUpdatedAt: z.iso.datetime(),
  })
  .partial();

async function assertMembers(projectId: number, userIds: (number | null | undefined)[]) {
  const ids = [...new Set(userIds.filter((v): v is number => typeof v === "number"))];
  if (!ids.length) return;
  const rows = await db
    .select({ id: schema.projectMembers.userId })
    .from(schema.projectMembers)
    .where(and(eq(schema.projectMembers.projectId, projectId), inArray(schema.projectMembers.userId, ids)));
  if (rows.length !== ids.length) throw new ApiError("bad_request", "Assignee and reviewer must be project members");
}

/** Parent must be a task in the same project and not create a cycle; milestone, status, and type must belong to the project (or be global). */
async function assertTaskRefs(
  projectId: number,
  taskId: number | null,
  input: { parentId?: number | null; milestoneId?: number | null; statusId?: number | null; typeId?: number | null; externalPartyId?: number | null },
  executor: DbOrTx = db,
) {
  if (input.statusId != null) {
    const [st] = await executor.select({ projectId: S.projectId }).from(S).where(eq(S.id, input.statusId));
    if (!st || (st.projectId !== null && st.projectId !== projectId)) {
      throw new ApiError("bad_request", "Status must be global or belong to the task's project");
    }
  }
  if (input.typeId != null) {
    const [ty] = await executor
      .select({ projectId: schema.taskTypes.projectId })
      .from(schema.taskTypes)
      .where(eq(schema.taskTypes.id, input.typeId));
    if (!ty || (ty.projectId !== null && ty.projectId !== projectId)) {
      throw new ApiError("bad_request", "Task type must be global or belong to the task's project");
    }
  }
  if (input.milestoneId) {
    const [m] = await executor.select({ projectId: schema.milestones.projectId }).from(schema.milestones).where(eq(schema.milestones.id, input.milestoneId));
    if (m?.projectId !== projectId) throw new ApiError("bad_request", "Milestone must belong to the task's project");
  }
  if (input.parentId) {
    if (input.parentId === taskId) throw new ApiError("bad_request", "A task cannot be its own parent");
    const [p] = await executor.select({ projectId: T.projectId }).from(T).where(and(eq(T.id, input.parentId), isNull(T.deletedAt)));
    if (p?.projectId !== projectId) throw new ApiError("bad_request", "Parent task must be in the same project");
    const upRows = await executor.execute<{ id: number }>(sql`
      with recursive up(id, parent_id, lvl) as (
        select id, parent_id, 1 from tasks where id = ${input.parentId} and deleted_at is null
        union all select t.id, t.parent_id, up.lvl + 1 from tasks t join up on t.id = up.parent_id
        where t.deleted_at is null and up.lvl < 20
      ) select id from up`);
    if (taskId && upRows.some((r) => Number(r.id) === taskId)) {
      throw new ApiError("bad_request", "That would make a task its own ancestor");
    }
    let childHeight = 0;
    if (taskId) {
      const [hRow] = await executor.execute<{ height: number }>(sql`
        with recursive down(id, lvl) as (
          select id, 0 from tasks where id = ${taskId} and deleted_at is null
          union all select t.id, down.lvl + 1 from tasks t join down on t.parent_id = down.id
          where t.deleted_at is null and down.lvl < 20
        ) select coalesce(max(lvl), 0)::int as height from down`);
      childHeight = Number(hRow?.height ?? 0);
    }
    if (exceedsTaskDepth(upRows.length, childHeight, MAX_TASK_DEPTH)) {
      throw new ApiError("bad_request", `Task hierarchy may be at most ${MAX_TASK_DEPTH} levels deep`);
    }
  }
  if (input.externalPartyId != null) {
    const [ep] = await executor
      .select({ id: schema.externalParties.id, projectId: schema.externalParties.projectId, isActive: schema.externalParties.isActive })
      .from(schema.externalParties)
      .where(eq(schema.externalParties.id, input.externalPartyId));
    if (!ep || (ep.projectId !== null && ep.projectId !== projectId)) {
      throw new ApiError("bad_request", "External party must be global or belong to the task's project");
    }
    if (!ep.isActive && taskId == null) {
      throw new ApiError("bad_request", "External party is inactive");
    }
  }
}

export async function createTask(
  actor: Actor,
  input: z.infer<typeof createTaskInput>,
): Promise<TaskDTO & { canEdit: boolean; deduplicated?: boolean }> {
  await assertCanEditContent(actor, input.projectId);
  const idempotencyKey = input.idempotencyKey?.trim() || null;
  const findExistingByIdem = async () => {
    if (!idempotencyKey) return null;
    const [hit] = await db
      .select({ id: T.id })
      .from(T)
      .where(and(eq(T.projectId, input.projectId), eq(T.idempotencyKey, idempotencyKey), isNull(T.deletedAt)))
      .limit(1);
    return hit?.id ?? null;
  };
  const existingId = await findExistingByIdem();
  if (existingId) {
    return { ...(await loadTask(actor, existingId)), deduplicated: true };
  }

  await assertMembers(input.projectId, [input.assigneeId, input.reviewerId]);
  await assertTaskRefs(input.projectId, null, input);
  if (input.discipline !== undefined && input.discipline !== null) {
    await assertValidDisciplineCode(input.discipline, { requireActive: true });
  }
  const statusId =
    input.statusId ??
    (
      await db
        .select({ id: S.id })
        .from(S)
        .where(and(eq(S.category, "todo"), or(isNull(S.projectId), eq(S.projectId, input.projectId))))
        .orderBy(sql`${S.projectId} is null asc`, asc(S.sortOrder))
        .limit(1)
    )[0]?.id;
  if (!statusId) throw new ApiError("internal", "No default status configured");
  const [status] = await db.select({ category: S.category }).from(S).where(eq(S.id, statusId));
  if (!status) throw new ApiError("bad_request", "Unknown status");
  const closed = (CLOSED as readonly string[]).includes(status.category);
  requireClosure(status.category, input.closure);
  if (!closed && input.closure) throw new ApiError("validation_failed", "Closure requires a closed status");
  const closure = input.closure ? closureInput.parse(input.closure) : null;
  const evidence = closure ? await normalizeClosureEvidence(actor, 0, closure) : [];

  const description =
    input.descriptionFormat === "markdown" && input.description != null
      ? markdownToHtml(input.description)
      : input.description;
  let resolvedWaitingOn = input.waitingOn;
  if (input.externalPartyId != null && (resolvedWaitingOn == null || resolvedWaitingOn.trim() === "")) {
    const [ep] = await db
      .select({ name: schema.externalParties.name, shortCode: schema.externalParties.shortCode })
      .from(schema.externalParties)
      .where(eq(schema.externalParties.id, input.externalPartyId));
    if (ep) resolvedWaitingOn = ep.shortCode?.trim() || ep.name;
  }
  const latestProgressFields = buildLatestProgressPatch(input.latestProgressSummary);
  const fields = { ...input, waitingOn: resolvedWaitingOn };
  delete fields.closure;
  delete fields.descriptionFormat;

  try {
    const id = await db.transaction(async (tx) => {
      if (input.parentId) {
        await tx.execute(sql`select id from tasks where id = ${input.parentId} and deleted_at is null for update`);
        await assertTaskRefs(input.projectId, null, { parentId: input.parentId }, tx);
      }
      const [{ seq }] = await tx
        .update(schema.projects)
        .set({ taskSeq: sql`${schema.projects.taskSeq} + 1` })
        .where(eq(schema.projects.id, input.projectId))
        .returning({ seq: schema.projects.taskSeq });
      const [row] = await tx
        .insert(T)
        .values({
          ...fields,
          ...latestProgressFields,
          description,
          discipline: input.discipline ?? null,
          sourceRef: input.sourceRef ?? null,
          idempotencyKey,
          statusId,
          number: seq,
          sortOrder: seq,
          estimateHours: input.estimateHours == null ? null : String(input.estimateHours),
          completedAt: status.category === "done" ? new Date() : null,
          creatorId: actor.user.id,
        })
        .returning({ id: T.id });
      if (closure) {
        await tx.insert(schema.taskClosures).values({
          taskId: row.id,
          actorId: actor.user.id,
          category: status.category as "done" | "cancelled",
          result: closure.result,
          evidence,
          viaAgent: actor.viaApiKey,
        });
      }
      await logChange(tx, actor, { entityType: "task", entityId: row.id, projectId: input.projectId, action: "created" });
      await notifyTaskPeople(tx, actor, row.id, input);
      return row.id;
    });
    return loadTask(actor, id);
  } catch (err) {
    if (idempotencyKey && isUniqueViolation(err)) {
      const raceId = await findExistingByIdem();
      if (raceId) return { ...(await loadTask(actor, raceId)), deduplicated: true };
    }
    throw err;
  }
}

type RefLabel = { id: number; label: string; key?: string } | null;

async function refLabels(field: string, ids: (number | null)[]): Promise<Map<number, RefLabel>> {
  const list = ids.filter((v): v is number => v != null);
  const out = new Map<number, RefLabel>();
  if (!list.length) return out;
  const table =
    field === "statusId" ? S : field === "typeId" ? schema.taskTypes : field === "priorityId" ? schema.taskPriorities : null;
  if (table) {
    const rows = await db.select({ id: table.id, key: table.key, name: table.name }).from(table).where(inArray(table.id, list));
    rows.forEach((r) => out.set(r.id, { id: r.id, key: r.key, label: r.name }));
  } else if (field === "milestoneId") {
    const rows = await db.select({ id: schema.milestones.id, name: schema.milestones.name }).from(schema.milestones).where(inArray(schema.milestones.id, list));
    rows.forEach((r) => out.set(r.id, { id: r.id, label: r.name }));
  } else if (field === "parentId") {
    const rows = await db
      .select({ id: T.id, number: T.number, key: schema.projects.key, title: T.title })
      .from(T)
      .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
      .where(inArray(T.id, list));
    rows.forEach((r) => out.set(r.id, { id: r.id, label: `${r.key}-${r.number} ${r.title}` }));
  } else if (field === "externalPartyId") {
    const rows = await db
      .select({ id: schema.externalParties.id, name: schema.externalParties.name, shortCode: schema.externalParties.shortCode })
      .from(schema.externalParties)
      .where(inArray(schema.externalParties.id, list));
    rows.forEach((r) => out.set(r.id, { id: r.id, label: r.shortCode ? `${r.shortCode} - ${r.name}` : r.name }));
  } else {
    const rows = await db.select({ id: schema.users.id, name: schema.users.displayName }).from(schema.users).where(inArray(schema.users.id, list));
    rows.forEach((r) => out.set(r.id, { id: r.id, label: r.name }));
  }
  return out;
}

const REF_FIELDS = new Set(["statusId", "typeId", "priorityId", "assigneeId", "reviewerId", "milestoneId", "parentId", "externalPartyId"]);

export async function applyTaskUpdateInTx(
  tx: Tx,
  actor: Actor,
  id: number,
  input: z.infer<typeof updateTaskInput>,
): Promise<{ projectId: number }> {
  if (input.parentId) {
    const [lo, hi] = id < input.parentId ? [id, input.parentId] : [input.parentId, id];
    await tx.execute(sql`select id from tasks where id in (${lo}, ${hi}) and deleted_at is null order by id for update`);
  }
  const [before] = await tx.select().from(T).where(and(eq(T.id, id), isNull(T.deletedAt))).for("update");
  if (!before) throw notFound("Task");
  await assertCanEditContent(actor, before.projectId);
  if (input.expectedUpdatedAt !== undefined) {
    assertExpectedUpdatedAt(before.updatedAt, input.expectedUpdatedAt);
  }
  await assertMembers(before.projectId, [input.assigneeId, input.reviewerId]);
  await assertTaskRefs(before.projectId, id, input, tx);
  if (input.discipline !== undefined && input.discipline !== null) {
    await assertValidDisciplineCode(input.discipline, { requireActive: true });
  }
  const start = input.startDate !== undefined ? input.startDate : before.startDate;
  const due = input.dueDate !== undefined ? input.dueDate : before.dueDate;
  if (start && due && start > due) {
    throw new ApiError("validation_failed", "Start date must be on or before due date", [{ path: "dueDate" }]);
  }

  let effectiveInput = input;
  if (input.externalPartyId != null && input.externalPartyId !== before.externalPartyId) {
    const [ep] = await tx
      .select({ name: schema.externalParties.name, shortCode: schema.externalParties.shortCode, isActive: schema.externalParties.isActive })
      .from(schema.externalParties)
      .where(eq(schema.externalParties.id, input.externalPartyId));
    if (!ep) throw new ApiError("bad_request", "External party not found");
    if (!ep.isActive) throw new ApiError("bad_request", "External party is inactive");
    if (input.waitingOn === undefined) {
      effectiveInput = { ...input, waitingOn: ep.shortCode?.trim() || ep.name };
    }
  } else if (input.externalPartyId != null && input.waitingOn === undefined && (!before.waitingOn || before.waitingOn.trim() === "")) {
    const [ep] = await tx
      .select({ name: schema.externalParties.name, shortCode: schema.externalParties.shortCode })
      .from(schema.externalParties)
      .where(eq(schema.externalParties.id, input.externalPartyId));
    if (ep) {
      effectiveInput = { ...input, waitingOn: ep.shortCode?.trim() || ep.name };
    }
  }

  const resolvedDescription =
    input.description !== undefined
      ? input.descriptionFormat === "markdown" && input.description != null
        ? markdownToHtml(input.description)
        : input.description
      : undefined;

  const patch: Partial<typeof T.$inferInsert> = {};
  const changes: FieldChange[] = [];
  for (const [field, raw] of Object.entries(effectiveInput)) {
    if (raw === undefined || field === "closure" || field === "descriptionFormat" || field === "expectedUpdatedAt") continue;
    const value =
      field === "estimateHours"
        ? raw == null
          ? null
          : String(raw)
        : field === "description"
          ? resolvedDescription
          : field === "latestProgressSummary"
            ? normalizeLatestProgressSummary(raw as string | null)
            : raw;
    const prev = (before as Record<string, unknown>)[field] ?? null;
    const same =
      field === "estimateHours"
        ? Number(prev ?? NaN) === Number(value ?? NaN) || prev === value
        : field === "sourceRef"
          ? JSON.stringify(prev ?? null) === JSON.stringify(value ?? null)
          : prev === value;
    if (same) continue;
    (patch as Record<string, unknown>)[field] = value;
    if (field === "latestProgressSummary") {
      patch.latestProgressAt = value ? new Date() : null;
    }
    if (REF_FIELDS.has(field)) {
      const labels = await refLabels(field, [prev as number | null, value as number | null]);
      changes.push({
        field: field.replace(/Id$/, ""),
        from: prev == null ? null : (labels.get(prev as number) ?? { id: prev, label: `#${prev}` }),
        to: value == null ? null : (labels.get(value as number) ?? { id: value, label: `#${value}` }),
      });
    } else {
      changes.push({
        field,
        from: field === "description" || field === "completionCriteria" ? null : prev,
        to: field === "description" || field === "completionCriteria" ? null : value,
      });
    }
  }
  const [beforeStatus] = await tx.select({ category: S.category }).from(S).where(eq(S.id, before.statusId));
  const [targetStatus] = patch.statusId
    ? await tx.select({ category: S.category }).from(S).where(eq(S.id, patch.statusId))
    : [beforeStatus];
  if (!targetStatus) throw new ApiError("bad_request", "Unknown status");
  if (
    patch.statusId &&
    beforeStatus.category !== targetStatus.category &&
    (targetStatus.category === "review" || targetStatus.category === "done")
  ) {
    const [proj] = await tx
      .select({ workflowRules: schema.projects.workflowRules })
      .from(schema.projects)
      .where(eq(schema.projects.id, before.projectId));
    const rules = proj?.workflowRules;
    if (rules && (rules.requireReviewerOnReview || rules.requireEvidenceOnReview || rules.requiredCustomFieldsByType)) {
      const effectiveReviewerId = patch.reviewerId !== undefined ? patch.reviewerId : before.reviewerId;
      const effectiveTypeId = patch.typeId !== undefined ? patch.typeId : before.typeId;
      let hasEvidence = !!(input.closure?.evidence?.length);
      if (!hasEvidence && targetStatus.category === "review" && rules.requireEvidenceOnReview) {
        const [att] = await tx.select({ id: schema.attachments.id }).from(schema.attachments).where(eq(schema.attachments.taskId, id)).limit(1);
        if (att) hasEvidence = true;
        if (!hasEvidence) {
          const [td] = await tx.select({ docId: schema.taskDocs.docId }).from(schema.taskDocs).where(eq(schema.taskDocs.taskId, id)).limit(1);
          if (td) hasEvidence = true;
        }
        if (!hasEvidence) {
          const [fu] = await tx.select({ id: schema.taskFollowUps.id }).from(schema.taskFollowUps).where(eq(schema.taskFollowUps.taskId, id)).limit(1);
          if (fu) hasEvidence = true;
        }
        if (!hasEvidence) {
          const [cl] = await tx
            .select({ id: schema.taskClosures.id })
            .from(schema.taskClosures)
            .where(and(eq(schema.taskClosures.taskId, id), sql`jsonb_array_length(${schema.taskClosures.evidence}) > 0`))
            .limit(1);
          if (cl) hasEvidence = true;
        }
      }
      let typeKey: string | null = null;
      if (effectiveTypeId && rules.requiredCustomFieldsByType) {
        const [ty] = await tx
          .select({ key: schema.taskTypes.key })
          .from(schema.taskTypes)
          .where(eq(schema.taskTypes.id, effectiveTypeId));
        typeKey = ty?.key ?? null;
      }
      evaluateWorkflowGates({
        beforeCategory: beforeStatus.category,
        targetCategory: targetStatus.category,
        workflowRules: rules,
        reviewerId: effectiveReviewerId ?? null,
        hasEvidence,
        typeKey,
        customFields: before.customFields,
      });
    }
  }
  const closing = (CLOSED as readonly string[]).includes(targetStatus.category)
    && beforeStatus.category !== targetStatus.category;
  if (closing) requireClosure(targetStatus.category, input.closure);
  else if (input.closure) throw new ApiError("validation_failed", "Closure requires a transition into a closed status");
  const closure = input.closure ? closureInput.parse(input.closure) : null;
  const evidence = closure ? await normalizeClosureEvidence(actor, id, closure) : [];
  if (!changes.length) return { projectId: before.projectId };

  if (patch.statusId) patch.completedAt = targetStatus.category === "done" ? new Date() : null;
  const updated = await tx.update(T).set(patch)
    .where(and(eq(T.id, id), eq(T.statusId, before.statusId), isNull(T.deletedAt)))
    .returning({ id: T.id });
  if (!updated.length) throw new ApiError("conflict", "Task status changed; refresh and retry");
  await logChange(tx, actor, { entityType: "task", entityId: id, projectId: before.projectId, action: "updated", changes });
  if (closure) {
    const [record] = await tx.insert(schema.taskClosures).values({
      taskId: id,
      actorId: actor.user.id,
      category: targetStatus.category as "done" | "cancelled",
      result: closure.result,
      evidence,
      viaAgent: actor.viaApiKey,
    }).returning({ id: schema.taskClosures.id });
    await logChange(tx, actor, {
      entityType: "task", entityId: id, projectId: before.projectId,
      action: "closure_recorded", meta: { closureId: record.id, category: targetStatus.category },
    });
  }
  await notifyTaskPeople(tx, actor, id, { assigneeId: patch.assigneeId, reviewerId: patch.reviewerId });
  return { projectId: before.projectId };
}

export async function updateTask(actor: Actor, ref: string | number, input: z.infer<typeof updateTaskInput>) {
  const id = await resolveTaskId(ref);
  await db.transaction((tx) => applyTaskUpdateInTx(tx, actor, id, input));
  return loadTask(actor, id);
}

export { bulkUpdateTasksInput };

export async function bulkUpdateTasks(actor: Actor, input: z.infer<typeof bulkUpdateTasksInput>) {
  const parsed = bulkUpdateTasksInput.parse(input);
  const ids = [...new Set(parsed.taskIds)];
  const rows = await db
    .select({ task: T })
    .from(T)
    .where(and(inArray(T.id, ids), isNull(T.deletedAt)));
  if (rows.length !== ids.length) throw notFound("Task");

  const projectIds = [...new Set(rows.map((r) => r.task.projectId))];
  for (const pid of projectIds) {
    await assertCanEditContent(actor, pid);
  }

  if (parsed.statusId !== undefined) {
    const [targetStatus] = await db
      .select({ id: S.id, category: S.category, projectId: S.projectId })
      .from(S)
      .where(eq(S.id, parsed.statusId));
    if (!targetStatus) throw new ApiError("bad_request", "Unknown status");
    if ((CLOSED as readonly string[]).includes(targetStatus.category)) {
      throw new ApiError("bad_request", "Bulk update cannot transition tasks into closed statuses");
    }
    if (targetStatus.projectId != null && rows.some((r) => r.task.projectId !== targetStatus.projectId)) {
      throw new ApiError("bad_request", "Status does not belong to all selected tasks' projects");
    }
  }

  if (parsed.priorityId != null) {
    const [priority] = await db
      .select({ id: schema.taskPriorities.id })
      .from(schema.taskPriorities)
      .where(eq(schema.taskPriorities.id, parsed.priorityId));
    if (!priority) throw new ApiError("bad_request", "Unknown priority");
  }

  if (parsed.assigneeId != null) {
    const [user] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(eq(schema.users.id, parsed.assigneeId), eq(schema.users.isActive, true)));
    if (!user) throw new ApiError("bad_request", "Unknown or inactive assignee");
    for (const pid of projectIds) {
      await assertMembers(pid, [parsed.assigneeId]);
    }
  }

  if (parsed.parentId != null) {
    const [parent] = await db
      .select({ id: T.id, projectId: T.projectId })
      .from(T)
      .where(and(eq(T.id, parsed.parentId), isNull(T.deletedAt)));
    if (!parent) throw notFound("Parent task");
    if (rows.some((r) => r.task.projectId !== parent.projectId)) {
      throw new ApiError("bad_request", "Parent task must be in the same project as all selected tasks");
    }
    for (const { task } of rows) {
      await assertTaskRefs(task.projectId, task.id, { parentId: parsed.parentId });
    }
  }

  const [statusLabels, priorityLabels, assigneeLabels, parentLabels] = await Promise.all([
    parsed.statusId !== undefined
      ? refLabels("statusId", [...rows.map((r) => r.task.statusId), parsed.statusId])
      : Promise.resolve(new Map<number, RefLabel>()),
    parsed.priorityId !== undefined
      ? refLabels("priorityId", [...rows.map((r) => r.task.priorityId), parsed.priorityId])
      : Promise.resolve(new Map<number, RefLabel>()),
    parsed.assigneeId !== undefined
      ? refLabels("assigneeId", [...rows.map((r) => r.task.assigneeId), parsed.assigneeId])
      : Promise.resolve(new Map<number, RefLabel>()),
    parsed.parentId !== undefined
      ? refLabels("parentId", [...rows.map((r) => r.task.parentId), parsed.parentId])
      : Promise.resolve(new Map<number, RefLabel>()),
  ]);

  const refMap: Record<string, Map<number, RefLabel>> = {
    statusId: statusLabels,
    priorityId: priorityLabels,
    assigneeId: assigneeLabels,
    parentId: parentLabels,
  };

  const fieldsToCheck: ("statusId" | "assigneeId" | "priorityId" | "nextFollowUpDate" | "waitingOn" | "parentId")[] = [
    "statusId",
    "assigneeId",
    "priorityId",
    "nextFollowUpDate",
    "waitingOn",
    "parentId",
  ];

  const updatedIds: number[] = [];
  await db.transaction(async (tx) => {
    const lockIds = [...new Set([...ids, ...(parsed.parentId ? [parsed.parentId] : [])])].sort((a, b) => a - b);
    await tx.execute(sql`select id from tasks where id in (${sql.join(lockIds.map((x) => sql`${x}`), sql`, `)}) and deleted_at is null order by id for update`);
    if (parsed.parentId != null) {
      for (const { task } of rows) {
        await assertTaskRefs(task.projectId, task.id, { parentId: parsed.parentId }, tx);
      }
    }
    for (const { task: before } of rows) {
      const patch: Partial<typeof T.$inferInsert> = {};
      const changes: FieldChange[] = [];
      for (const field of fieldsToCheck) {
        const value = parsed[field];
        if (value === undefined) continue;
        const prev = (before[field] ?? null) as string | number | null;
        if (prev === (value ?? null)) continue;
        (patch as Record<string, unknown>)[field] = value;
        if (field in refMap) {
          const labels = refMap[field];
          changes.push({
            field: field.replace(/Id$/, ""),
            from: prev == null ? null : (labels.get(prev as number) ?? { id: prev, label: `#${prev}` }),
            to: value == null ? null : (labels.get(value as number) ?? { id: value, label: `#${value}` }),
          });
        } else {
          changes.push({ field, from: prev, to: value });
        }
      }
      if (!changes.length) continue;
      if (patch.statusId !== undefined) patch.completedAt = null;
      await tx.update(T).set(patch).where(and(eq(T.id, before.id), isNull(T.deletedAt)));
      await logChange(tx, actor, {
        entityType: "task",
        entityId: before.id,
        projectId: before.projectId,
        action: "updated",
        changes,
      });
      if (patch.assigneeId != null) {
        await notifyTaskPeople(tx, actor, before.id, { assigneeId: patch.assigneeId });
      }
      updatedIds.push(before.id);
    }
  });

  return { updated: updatedIds.length, taskIds: updatedIds };
}

export type DeleteSubtaskStrategy = "block" | "promote" | "cascade";

export async function deleteTask(actor: Actor, ref: string | number, opts: { subtaskStrategy?: DeleteSubtaskStrategy } = {}) {
  const id = await resolveTaskId(ref);
  const [before] = await db.select().from(T).where(and(eq(T.id, id), isNull(T.deletedAt)));
  if (!before) throw notFound("Task");
  await assertCanEditContent(actor, before.projectId);
  if (!isAdmin(actor) && before.creatorId !== actor.user.id) {
    const role = await memberRole(before.projectId, actor.user.id);
    if (role !== "owner" && role !== "admin") throw new ApiError("forbidden", "Only the creator or project admins can delete a task");
  }
  const strategy: DeleteSubtaskStrategy = opts.subtaskStrategy ?? "block";
  await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(T).where(and(eq(T.id, id), isNull(T.deletedAt))).for("update");
    if (!locked) throw notFound("Task");
    const children = await tx.select({ id: T.id }).from(T).where(and(eq(T.parentId, id), isNull(T.deletedAt)));
    if (children.length && strategy === "block") {
      throw new ApiError("conflict", "Task has active subtasks", { code: "has_subtasks", subtaskCount: children.length });
    }
    const parentLabel = children.length && strategy === "promote" ? (await refLabels("parentId", [id])).get(id) ?? null : null;
    const now = new Date();
    if (children.length && strategy === "promote") {
      await tx.update(T).set({ parentId: null }).where(and(eq(T.parentId, id), isNull(T.deletedAt)));
      for (const child of children) {
        await logChange(tx, actor, {
          entityType: "task",
          entityId: child.id,
          projectId: locked.projectId,
          action: "updated",
          changes: [{ field: "parent", from: parentLabel, to: null }],
        });
      }
      await tx.update(T).set({ deletedAt: now }).where(eq(T.id, id));
      await logChange(tx, actor, { entityType: "task", entityId: id, projectId: locked.projectId, action: "deleted", meta: { title: locked.title, promotedSubtasks: children.length } });
    } else if (children.length && strategy === "cascade") {
      const descRows = await tx.execute<{ id: number }>(sql`
        with recursive down(id) as (
          select id from tasks where parent_id = ${id} and deleted_at is null
          union all select t.id from tasks t join down on t.parent_id = down.id where t.deleted_at is null
        ) select id from down`);
      const descIds = descRows.map((r) => Number(r.id)).filter((v) => v > 0);
      await tx.update(T).set({ deletedAt: now }).where(inArray(T.id, [id, ...descIds]));
      await logChange(tx, actor, { entityType: "task", entityId: id, projectId: locked.projectId, action: "deleted", meta: { title: locked.title, cascadedSubtasks: descIds.length } });
    } else {
      await tx.update(T).set({ deletedAt: now }).where(eq(T.id, id));
      await logChange(tx, actor, { entityType: "task", entityId: id, projectId: locked.projectId, action: "deleted", meta: { title: locked.title } });
    }
  });
}

export async function taskIdFor(actor: Actor, ref: string | number, opts: { edit?: boolean } = {}) {
  const id = await resolveTaskId(ref);
  const [row] = await db.select({ projectId: T.projectId }).from(T).where(and(eq(T.id, id), isNull(T.deletedAt)));
  if (!row) throw notFound("Task");
  if (opts.edit) await assertCanEditContent(actor, row.projectId);
  else await assertCanView(actor, row.projectId);
  return { id, projectId: row.projectId };
}

/** Counts used by the dashboard for the current user. */
export async function myTaskCounts(actor: Actor) {
  const me = actor.user.id;
  const open = notInArray(S.category, [...CLOSED]);
  const visible = await visibleProjectIds(actor);
  const scope = and(
    isNull(T.deletedAt),
    eq(schema.projects.status, "active"),
    visible ? (visible.length ? inArray(T.projectId, visible) : sql`false`) : undefined,
  );
  const today = isoDate();
  const [row] = await db
    .select({
      assigned: sql<number>`count(*) filter (where ${T.assigneeId} = ${me} and ${open})`,
      created: sql<number>`count(*) filter (where ${T.creatorId} = ${me} and ${open})`,
      reviewing: sql<number>`count(*) filter (where ${T.reviewerId} = ${me} and ${open})`,
      pendingReview: sql<number>`count(*) filter (where ${T.reviewerId} = ${me} and ${S.category} = 'review')`,
      inProgress: sql<number>`count(*) filter (where ${T.assigneeId} = ${me} and ${S.category} = 'in_progress')`,
      overdue: sql<number>`count(*) filter (where ${T.assigneeId} = ${me} and ${open} and ${T.dueDate} < ${today})`,
      dueSoon: sql<number>`count(*) filter (where ${T.assigneeId} = ${me} and ${open} and ${T.dueDate} >= ${today} and ${T.dueDate} <= ${isoDate(7)})`,
      doneThisWeek: sql<number>`count(*) filter (where ${T.assigneeId} = ${me} and ${S.category} = 'done' and ${T.completedAt} >= now() - interval '7 days')`,
    })
    .from(T)
    .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .innerJoin(S, eq(S.id, T.statusId))
    .where(scope);
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)])) as Record<keyof typeof row, number>;
}

export async function statusBreakdown(actor: Actor, projectId: number) {
  await assertCanView(actor, projectId);
  const rows = await db
    .select({ statusId: S.id, n: count() })
    .from(T)
    .innerJoin(S, eq(S.id, T.statusId))
    .where(and(eq(T.projectId, projectId), isNull(T.deletedAt)))
    .groupBy(S.id);
  return new Map(rows.map((r) => [r.statusId, Number(r.n)]));
}

export async function myUpcomingTasks(actor: Actor, limit = 8) {
  const visible = await visibleProjectIds(actor);
  const rows = await baseQuery()
    .where(
      and(
        isNull(T.deletedAt),
        eq(T.assigneeId, actor.user.id),
        eq(schema.projects.status, "active"),
        notInArray(S.category, [...CLOSED]),
        isNotNull(T.dueDate),
        visible ? (visible.length ? inArray(T.projectId, visible) : sql`false`) : undefined,
      ),
    )
    .orderBy(asc(T.dueDate), desc(schema.taskPriorities.level))
    .limit(limit);
  return rows.map((r) => toDTO(r));
}

export async function myReviewQueue(actor: Actor, limit = 5) {
  const visible = await visibleProjectIds(actor);
  const rows = await baseQuery()
    .where(
      and(
        isNull(T.deletedAt),
        eq(T.reviewerId, actor.user.id),
        eq(S.category, "review"),
        ne(schema.projects.status, "archived"),
        visible ? (visible.length ? inArray(T.projectId, visible) : sql`false`) : undefined,
      ),
    )
    .orderBy(desc(T.updatedAt))
    .limit(limit);
  return rows.map((r) => toDTO(r));
}
