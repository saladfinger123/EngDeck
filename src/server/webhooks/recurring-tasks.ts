// Imported by instrumentation.ts, so this module must not import "server-only".
import { createHash } from "node:crypto";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import type { TaskTemplateItem, TaskTemplateRecurrence } from "@/db/schema";
import { ApiError, conflict, notFound } from "../errors";
import { enqueueWebhookEvent } from "./dispatch";

const TT = schema.taskTemplates;
const T = schema.tasks;
export const MAX_TEMPLATE_DEPTH = 3;

function localYmd(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDaysToYmd(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function expandTemplateItemDates(
  item: Pick<TaskTemplateItem, "startOffsetDays" | "dueOffsetDays">,
  baseDate: string,
): { startDate: string | null; dueDate: string | null } {
  const startDate = item.startOffsetDays != null ? addDaysToYmd(baseDate, item.startOffsetDays) : null;
  const dueDate = item.dueOffsetDays != null ? addDaysToYmd(baseDate, item.dueOffsetDays) : null;
  if (startDate && dueDate && startDate > dueDate) {
    throw new ApiError("validation_failed", "Template item startOffsetDays cannot exceed dueOffsetDays");
  }
  return { startDate, dueDate };
}

/** Validates WBS parentTempId links, prevents cycles, enforces depth <= 3, and returns topological order. */
export function validateTemplateItems(items: TaskTemplateItem[]): TaskTemplateItem[] {
  if (!items.length) {
    throw new ApiError("validation_failed", "Task template must contain at least one item");
  }
  const byTempId = new Map<string, TaskTemplateItem>();
  for (const item of items) {
    const tid = item.tempId.trim();
    if (!tid) throw new ApiError("validation_failed", "Template item tempId is required");
    if (byTempId.has(tid)) {
      throw new ApiError("validation_failed", `Duplicate template item tempId: ${tid}`);
    }
    byTempId.set(tid, { ...item, tempId: tid, parentTempId: item.parentTempId?.trim() || null });
  }

  const depthCache = new Map<string, number>();
  const visiting = new Set<string>();
  const getDepth = (tid: string): number => {
    const cached = depthCache.get(tid);
    if (cached != null) return cached;
    if (visiting.has(tid)) {
      throw new ApiError("validation_failed", `Cycle detected in template items at ${tid}`);
    }
    visiting.add(tid);
    const item = byTempId.get(tid)!;
    let depth = 1;
    if (item.parentTempId) {
      if (item.parentTempId === tid) {
        throw new ApiError("validation_failed", `Template item ${tid} cannot be its own parent`);
      }
      if (!byTempId.has(item.parentTempId)) {
        throw new ApiError("validation_failed", `Unknown parentTempId "${item.parentTempId}" on item "${tid}"`);
      }
      depth = 1 + getDepth(item.parentTempId);
    }
    visiting.delete(tid);
    if (depth > MAX_TEMPLATE_DEPTH) {
      throw new ApiError("validation_failed", `Task template hierarchy may be at most ${MAX_TEMPLATE_DEPTH} levels deep`);
    }
    depthCache.set(tid, depth);
    return depth;
  };

  const normalized = [...byTempId.values()];
  for (const item of normalized) getDepth(item.tempId);

  return normalized.sort((a, b) => depthCache.get(a.tempId)! - depthCache.get(b.tempId)!);
}

/** Computes the next YYYY-MM-DD run date strictly after `fromDate`. */
export function computeNextRunDate(
  recurrence: Pick<TaskTemplateRecurrence, "frequency" | "interval" | "dayOfWeek" | "dayOfMonth">,
  fromDate: string,
): string {
  const interval = Math.max(1, Math.floor(recurrence.interval ?? 1));
  if (recurrence.frequency === "daily") {
    return addDaysToYmd(fromDate, interval);
  }
  if (recurrence.frequency === "weekly") {
    let candidate = addDaysToYmd(fromDate, interval * 7);
    if (recurrence.dayOfWeek != null && recurrence.dayOfWeek >= 0 && recurrence.dayOfWeek <= 6) {
      const [y, m, d] = candidate.split("-").map(Number);
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      candidate = addDaysToYmd(candidate, recurrence.dayOfWeek - dow);
      if (candidate <= fromDate) {
        candidate = addDaysToYmd(candidate, 7);
      }
    }
    return candidate;
  }
  const [y, m, d] = fromDate.split("-").map(Number);
  const targetMonthTotal = (m - 1) + interval;
  const targetYear = y + Math.floor(targetMonthTotal / 12);
  const targetMonth0 = ((targetMonthTotal % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth0 + 1, 0)).getUTCDate();
  const desiredDay = recurrence.dayOfMonth != null ? Math.min(Math.max(1, Math.floor(recurrence.dayOfMonth)), 31) : d;
  const finalDay = Math.min(desiredDay, lastDay);
  return `${targetYear}-${String(targetMonth0 + 1).padStart(2, "0")}-${String(finalDay).padStart(2, "0")}`;
}

export function buildTemplateItemIdempotencyKey(prefix: string, tempId: string): string {
  const raw = `${prefix}:${tempId}`;
  if (raw.length <= 128) return raw;
  const hash = createHash("sha256").update(raw).digest("hex").slice(0, 24);
  return `${prefix.slice(0, 100)}:${hash}`;
}

export type ApplyTemplateResultItem = {
  id: number;
  key: string;
  title: string;
  tempId: string;
  parentTempId: string | null;
  deduplicated: boolean;
};

export type ApplyTemplateResult = {
  templateId: number;
  projectId: number;
  baseDate: string;
  createdCount: number;
  deduplicatedCount: number;
  tasks: ApplyTemplateResultItem[];
};

export type ApplyTemplateTxOpts = {
  projectId: number;
  baseDate?: string;
  assigneeId?: number | null;
  idempotencyPrefix?: string | null;
  actor: { id: number; username: string; displayName: string };
  viaAgent: boolean;
};

/** Expands a task template into 1-3 level WBS tasks inside an existing transaction. */
export async function applyTemplateItemsInTx(
  tx: Tx,
  template: {
    id: number;
    discipline: string | null;
    items: TaskTemplateItem[];
  },
  opts: ApplyTemplateTxOpts,
): Promise<ApplyTemplateResult> {
  const baseDate = opts.baseDate ?? localYmd();
  const sortedItems = validateTemplateItems(template.items);

  const [project] = await tx
    .select({ id: schema.projects.id, key: schema.projects.key, status: schema.projects.status })
    .from(schema.projects)
    .where(eq(schema.projects.id, opts.projectId))
    .for("update");
  if (!project) throw notFound("Project");
  if (project.status === "archived") throw conflict("Archived projects are read-only");

  if (opts.assigneeId != null) {
    const [member] = await tx
      .select({ userId: schema.projectMembers.userId })
      .from(schema.projectMembers)
      .where(and(eq(schema.projectMembers.projectId, project.id), eq(schema.projectMembers.userId, opts.assigneeId)));
    if (!member) {
      throw new ApiError("bad_request", "Assignee must be a member of the target project");
    }
  }

  const [statuses, types, priorities] = await Promise.all([
    tx
      .select({
        id: schema.taskStatuses.id,
        category: schema.taskStatuses.category,
        projectId: schema.taskStatuses.projectId,
        sortOrder: schema.taskStatuses.sortOrder,
      })
      .from(schema.taskStatuses)
      .where(or(isNull(schema.taskStatuses.projectId), eq(schema.taskStatuses.projectId, project.id)))
      .orderBy(asc(schema.taskStatuses.sortOrder), asc(schema.taskStatuses.id)),
    tx
      .select({ id: schema.taskTypes.id, key: schema.taskTypes.key, projectId: schema.taskTypes.projectId })
      .from(schema.taskTypes)
      .where(or(isNull(schema.taskTypes.projectId), eq(schema.taskTypes.projectId, project.id))),
    tx.select({ id: schema.taskPriorities.id, key: schema.taskPriorities.key }).from(schema.taskPriorities),
  ]);

  const todoStatus = statuses.find((s) => s.category === "todo") ?? statuses[0];
  if (!todoStatus) throw new ApiError("bad_request", "Project has no statuses");

  const typeIdByKey = new Map<string, number>();
  for (const t of types) {
    if (!typeIdByKey.has(t.key) || t.projectId === project.id) typeIdByKey.set(t.key, t.id);
  }
  const priorityIdByKey = new Map(priorities.map((p) => [p.key, p.id]));

  const createdByTempId = new Map<string, number>();
  const resultTasks: ApplyTemplateResultItem[] = [];
  let createdCount = 0;
  let deduplicatedCount = 0;

  for (const item of sortedItems) {
    const parentId = item.parentTempId ? (createdByTempId.get(item.parentTempId) ?? null) : null;
    const idempotencyKey = opts.idempotencyPrefix
      ? buildTemplateItemIdempotencyKey(opts.idempotencyPrefix, item.tempId)
      : null;

    if (idempotencyKey) {
      const [existing] = await tx
        .select({ id: T.id, number: T.number, title: T.title })
        .from(T)
        .where(and(eq(T.projectId, project.id), eq(T.idempotencyKey, idempotencyKey), isNull(T.deletedAt)))
        .limit(1);
      if (existing) {
        createdByTempId.set(item.tempId, existing.id);
        deduplicatedCount++;
        resultTasks.push({
          id: existing.id,
          key: `${project.key}-${existing.number}`,
          title: existing.title,
          tempId: item.tempId,
          parentTempId: item.parentTempId ?? null,
          deduplicated: true,
        });
        continue;
      }
    }

    const { startDate, dueDate } = expandTemplateItemDates(item, baseDate);
    const typeId = item.typeKey ? (typeIdByKey.get(item.typeKey) ?? null) : null;
    const priorityId = item.priorityKey ? (priorityIdByKey.get(item.priorityKey) ?? null) : null;
    const discipline = item.discipline ?? template.discipline ?? null;

    const [{ seq }] = await tx
      .update(schema.projects)
      .set({ taskSeq: sql`${schema.projects.taskSeq} + 1` })
      .where(eq(schema.projects.id, project.id))
      .returning({ seq: schema.projects.taskSeq });

    const [row] = await tx
      .insert(T)
      .values({
        projectId: project.id,
        number: seq,
        sortOrder: seq,
        title: item.title.trim(),
        description: item.description ?? null,
        discipline,
        statusId: todoStatus.id,
        typeId,
        priorityId,
        assigneeId: opts.assigneeId ?? null,
        creatorId: opts.actor.id,
        parentId,
        startDate,
        dueDate,
        estimateHours: item.estimateHours != null ? String(item.estimateHours) : null,
        completionCriteria: item.completionCriteria ?? null,
        waitingOn: item.waitingOn ?? null,
        idempotencyKey,
      })
      .returning({ id: T.id, number: T.number, title: T.title });

    await tx.insert(schema.changeLogs).values({
      entityType: "task",
      entityId: row.id,
      projectId: project.id,
      action: "created",
      changes: [],
      meta: { templateId: template.id, tempId: item.tempId },
      actorId: opts.actor.id,
      viaAgent: opts.viaAgent,
    });
    await enqueueWebhookEvent(tx, {
      entityType: "task",
      entityId: row.id,
      projectId: project.id,
      action: "created",
      changes: [],
      meta: { templateId: template.id, tempId: item.tempId },
      actor: opts.actor,
      viaAgent: opts.viaAgent,
    });

    createdByTempId.set(item.tempId, row.id);
    createdCount++;
    resultTasks.push({
      id: row.id,
      key: `${project.key}-${row.number}`,
      title: row.title,
      tempId: item.tempId,
      parentTempId: item.parentTempId ?? null,
      deduplicated: false,
    });
  }

  return {
    templateId: template.id,
    projectId: project.id,
    baseDate,
    createdCount,
    deduplicatedCount,
    tasks: resultTasks,
  };
}

let running = false;

/** Applies active recurring task templates where `nextRunDate <= today` and advances `nextRunDate`. */
export async function runRecurringTasksTick(): Promise<{ processed: number; createdTasks: number }> {
  if (running) return { processed: 0, createdTasks: 0 };
  running = true;
  try {
    const today = localYmd();
    return await db.transaction(async (tx) => {
      const [lock] = await tx.execute<{ locked: boolean }>(sql`select pg_try_advisory_xact_lock(724918202) as locked`);
      if (!lock?.locked) return { processed: 0, createdTasks: 0 };

      const dueTemplates = await tx
        .select()
        .from(TT)
        .where(
          and(
            sql`${TT.recurrence} is not null`,
            sql`(${TT.recurrence}->>'enabled')::boolean = true`,
            sql`(${TT.recurrence}->>'nextRunDate') <= ${today}`,
          ),
        )
        .for("update");

      if (!dueTemplates.length) return { processed: 0, createdTasks: 0 };

      const [fallbackAdmin] = await tx
        .select({ id: schema.users.id, username: schema.users.username, displayName: schema.users.displayName })
        .from(schema.users)
        .where(and(eq(schema.users.role, "super_admin"), eq(schema.users.isActive, true)))
        .orderBy(asc(schema.users.id))
        .limit(1);

      let processed = 0;
      let createdTasks = 0;

      for (const tpl of dueTemplates) {
        const rec = tpl.recurrence;
        if (!rec?.enabled || !rec.nextRunDate) continue;
        const targetProjectId = tpl.projectId ?? rec.projectId ?? null;
        if (!targetProjectId) continue;

        let actorUser = fallbackAdmin;
        if (tpl.createdById) {
          const [creator] = await tx
            .select({ id: schema.users.id, username: schema.users.username, displayName: schema.users.displayName })
            .from(schema.users)
            .where(and(eq(schema.users.id, tpl.createdById), eq(schema.users.isActive, true)));
          if (creator) actorUser = creator;
        }
        if (!actorUser) continue;

        const runDate = rec.nextRunDate;
        const applied = await applyTemplateItemsInTx(tx, tpl, {
          projectId: targetProjectId,
          baseDate: runDate,
          assigneeId: rec.assigneeId ?? null,
          idempotencyPrefix: `tpl:${tpl.id}:${runDate}`,
          actor: actorUser,
          viaAgent: false,
        });

        let nextRunDate = computeNextRunDate(rec, runDate);
        for (let guard = 0; guard < 366 && nextRunDate <= today; guard++) {
          nextRunDate = computeNextRunDate(rec, nextRunDate);
        }

        const updatedRecurrence: TaskTemplateRecurrence = {
          ...rec,
          nextRunDate,
          lastRunAt: new Date().toISOString(),
        };
        await tx
          .update(TT)
          .set({ recurrence: updatedRecurrence, updatedAt: new Date() })
          .where(eq(TT.id, tpl.id));

        processed++;
        createdTasks += applied.createdCount;
      }

      return { processed, createdTasks };
    });
  } finally {
    running = false;
  }
}

const g = globalThis as unknown as { engdeckRecurringTasksWorker?: ReturnType<typeof setInterval> };

/** Starts the hourly recurring task-template worker in Node runtime. */
export function startRecurringTasksWorker(intervalMs = 60 * 60_000) {
  if (g.engdeckRecurringTasksWorker) return;
  const bootTimer = setTimeout(() => {
    runRecurringTasksTick().catch((err) => console.error("[recurring-tasks] tick failed", err));
  }, 45_000);
  bootTimer.unref?.();
  g.engdeckRecurringTasksWorker = setInterval(() => {
    runRecurringTasksTick().catch((err) => console.error("[recurring-tasks] tick failed", err));
  }, intervalMs);
  g.engdeckRecurringTasksWorker.unref?.();
}
