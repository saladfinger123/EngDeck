import "server-only";
import { and, asc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { TaskTemplateItem, TaskTemplateRecurrence } from "@/db/schema";
import { DISCIPLINE_CODE_RE } from "@/lib/doc-engineering";
import { isProjectAllowedByScope, isProjectScopedKey } from "../api-key-scope";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";
import {
  addDaysToYmd,
  applyTemplateItemsInTx,
  buildTemplateItemIdempotencyKey,
  computeNextRunDate,
  expandTemplateItemDates,
  MAX_TEMPLATE_DEPTH,
  validateTemplateItems,
  type ApplyTemplateResult,
  type ApplyTemplateResultItem,
} from "../webhooks/recurring-tasks";
import { isoDate, userSummaryColumns, type UserSummary } from "./common";
import { assertValidDisciplineCode } from "./disciplines";
import { assertCanEditContent, assertCanManage, assertCanView, getProject, visibleProjectIds } from "./projects";

export {
  addDaysToYmd,
  buildTemplateItemIdempotencyKey,
  computeNextRunDate,
  expandTemplateItemDates,
  MAX_TEMPLATE_DEPTH,
  validateTemplateItems,
  type ApplyTemplateResult,
  type ApplyTemplateResultItem,
};

const TT = schema.taskTemplates;
const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

export const taskTemplateItemInput = z.object({
  tempId: z.string().trim().min(1).max(64),
  parentTempId: z.preprocess(emptyToNull, z.string().trim().max(64).nullish()),
  title: z.string().trim().min(1).max(500),
  description: z.preprocess(emptyToNull, z.string().max(100_000).nullish()),
  discipline: z.preprocess(emptyToNull, z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullish()),
  typeKey: z.preprocess(emptyToNull, z.string().trim().max(40).nullish()),
  priorityKey: z.preprocess(emptyToNull, z.string().trim().max(40).nullish()),
  startOffsetDays: z.number().int().min(-3650).max(3650).nullish(),
  dueOffsetDays: z.number().int().min(-3650).max(3650).nullish(),
  estimateHours: z.number().min(0).max(100_000).nullish(),
  completionCriteria: z.preprocess(emptyToNull, z.string().trim().max(20_000).nullish()),
  waitingOn: z.preprocess(emptyToNull, z.string().trim().max(200).nullish()),
});

export const taskTemplateRecurrenceInput = z.object({
  enabled: z.boolean().default(true),
  frequency: z.enum(["daily", "weekly", "monthly"]),
  interval: z.number().int().min(1).max(365).default(1),
  dayOfWeek: z.number().int().min(0).max(6).nullish(),
  dayOfMonth: z.number().int().min(1).max(31).nullish(),
  nextRunDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lastRunAt: z.string().nullish(),
  projectId: z.number().int().positive().nullish(),
  assigneeId: z.number().int().positive().nullish(),
});

export const listTaskTemplatesQuery = z.object({
  projectId: z.coerce.number().int().positive().optional(),
  project: z.string().trim().min(1).max(40).optional(),
  includeOrg: z
    .preprocess((v) => (v === "false" ? false : v === "true" ? true : v), z.boolean().default(true)),
});

export const createTaskTemplateInput = z.object({
  projectId: z.number().int().positive().nullish(),
  name: z.string().trim().min(1).max(160),
  description: z.preprocess(emptyToNull, z.string().trim().max(5000).nullish()),
  discipline: z.preprocess(emptyToNull, z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullish()),
  items: z.array(taskTemplateItemInput).min(1).max(200),
  recurrence: taskTemplateRecurrenceInput.nullish(),
});

export const updateTaskTemplateInput = createTaskTemplateInput.omit({ projectId: true }).partial();

export const applyTaskTemplateInput = z.object({
  projectId: z.union([z.number().int().positive(), z.string().trim().min(1).max(40)]).optional(),
  baseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  assigneeId: z.number().int().positive().nullish(),
  idempotencyPrefix: z.string().trim().min(1).max(80).nullish(),
});

export type TaskTemplateDTO = {
  id: number;
  projectId: number | null;
  projectKey: string | null;
  name: string;
  description: string | null;
  discipline: string | null;
  items: TaskTemplateItem[];
  recurrence: TaskTemplateRecurrence | null;
  createdBy: UserSummary | null;
  createdAt: Date;
  updatedAt: Date;
};

function toDTO(row: {
  template: typeof TT.$inferSelect;
  projectKey: string | null;
  createdBy: UserSummary | null;
}): TaskTemplateDTO {
  const t = row.template;
  return {
    id: t.id,
    projectId: t.projectId ?? null,
    projectKey: row.projectKey ?? null,
    name: t.name,
    description: t.description ?? null,
    discipline: t.discipline ?? null,
    items: (t.items ?? []) as TaskTemplateItem[],
    recurrence: (t.recurrence ?? null) as TaskTemplateRecurrence | null,
    createdBy: row.createdBy ?? null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

async function resolveProjectIdOpt(projectId?: number, projectRef?: string | number): Promise<number | undefined> {
  if (projectId != null) return projectId;
  if (projectRef === undefined) return undefined;
  if (typeof projectRef === "number" || /^\d+$/.test(String(projectRef))) return Number(projectRef);
  const [p] = await db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(eq(schema.projects.key, String(projectRef).toUpperCase()));
  if (!p) throw notFound("Project");
  return p.id;
}

export async function listTaskTemplates(
  actor: Actor,
  rawQuery: z.input<typeof listTaskTemplatesQuery> = {},
): Promise<TaskTemplateDTO[]> {
  const query = listTaskTemplatesQuery.parse(rawQuery);
  const projectId = await resolveProjectIdOpt(query.projectId, query.project);

  const filters: SQL[] = [];
  if (projectId != null) {
    await assertCanView(actor, projectId);
    filters.push(query.includeOrg ? or(eq(TT.projectId, projectId), isNull(TT.projectId))! : eq(TT.projectId, projectId));
  } else {
    const visible = await visibleProjectIds(actor);
    if (visible !== null) {
      if (visible.length === 0) {
        if (!query.includeOrg) return [];
        filters.push(isNull(TT.projectId));
      } else {
        filters.push(query.includeOrg ? or(inArray(TT.projectId, visible), isNull(TT.projectId))! : inArray(TT.projectId, visible));
      }
    } else if (!query.includeOrg) {
      filters.push(sql`${TT.projectId} is not null`);
    }
  }

  const rows = await db
    .select({
      template: TT,
      projectKey: schema.projects.key,
      createdBy: userSummaryColumns,
    })
    .from(TT)
    .leftJoin(schema.projects, eq(schema.projects.id, TT.projectId))
    .leftJoin(schema.users, eq(schema.users.id, TT.createdById))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(sql`${TT.projectId} is not null asc`, asc(TT.name), asc(TT.id));

  return rows.map(toDTO);
}

export async function getTaskTemplate(actor: Actor, id: number): Promise<TaskTemplateDTO> {
  const [row] = await db
    .select({
      template: TT,
      projectKey: schema.projects.key,
      createdBy: userSummaryColumns,
    })
    .from(TT)
    .leftJoin(schema.projects, eq(schema.projects.id, TT.projectId))
    .leftJoin(schema.users, eq(schema.users.id, TT.createdById))
    .where(eq(TT.id, id));
  if (!row) throw notFound("Task template");
  if (row.template.projectId != null) {
    await assertCanView(actor, row.template.projectId);
  }
  return toDTO(row);
}

async function assertCanManageTemplateScope(actor: Actor, projectId: number | null) {
  if (projectId == null) {
    if (!isAdmin(actor)) {
      throw forbidden("Only administrators can manage organization-wide task templates");
    }
    if (isProjectScopedKey(actor.apiKeyScope)) {
      throw forbidden("Project-scoped API keys cannot manage organization-wide task templates");
    }
    return;
  }
  await assertCanManage(actor, projectId);
}

async function validateTemplatePayload(
  discipline: string | null | undefined,
  items: TaskTemplateItem[] | undefined,
  recurrence: TaskTemplateRecurrence | null | undefined,
  scopeProjectId: number | null,
) {
  if (discipline) await assertValidDisciplineCode(discipline, { requireActive: true });
  if (items) {
    const sorted = validateTemplateItems(items);
    const seenDisc = new Set<string>();
    for (const item of sorted) {
      expandTemplateItemDates(item, "2026-01-01");
      if (item.discipline && !seenDisc.has(item.discipline)) {
        seenDisc.add(item.discipline);
        await assertValidDisciplineCode(item.discipline, { requireActive: true });
      }
    }
  }
  if (recurrence?.projectId != null && scopeProjectId != null && recurrence.projectId !== scopeProjectId) {
    throw new ApiError("validation_failed", "Recurrence target project must match template project");
  }
}

export async function createTaskTemplate(
  actor: Actor,
  rawInput: z.input<typeof createTaskTemplateInput>,
): Promise<TaskTemplateDTO> {
  const input = createTaskTemplateInput.parse(rawInput);
  const projectId = input.projectId ?? null;
  await assertCanManageTemplateScope(actor, projectId);
  const normalizedItems = validateTemplateItems(input.items as TaskTemplateItem[]);
  await validateTemplatePayload(input.discipline, normalizedItems, input.recurrence ?? null, projectId);

  const [inserted] = await db
    .insert(TT)
    .values({
      projectId,
      name: input.name,
      description: input.description ?? null,
      discipline: input.discipline ?? null,
      items: normalizedItems,
      recurrence: (input.recurrence ?? null) as TaskTemplateRecurrence | null,
      createdById: actor.user.id,
    })
    .returning({ id: TT.id });

  return getTaskTemplate(actor, inserted.id);
}

export async function updateTaskTemplate(
  actor: Actor,
  id: number,
  rawInput: z.input<typeof updateTaskTemplateInput>,
): Promise<TaskTemplateDTO> {
  const input = updateTaskTemplateInput.parse(rawInput);
  const existing = await getTaskTemplate(actor, id);
  await assertCanManageTemplateScope(actor, existing.projectId);

  const normalizedItems = input.items ? validateTemplateItems(input.items as TaskTemplateItem[]) : undefined;
  await validateTemplatePayload(
    input.discipline,
    normalizedItems,
    input.recurrence === undefined ? existing.recurrence : (input.recurrence ?? null),
    existing.projectId,
  );

  const patch: Partial<typeof TT.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.description !== undefined) patch.description = input.description ?? null;
  if (input.discipline !== undefined) patch.discipline = input.discipline ?? null;
  if (normalizedItems !== undefined) patch.items = normalizedItems;
  if (input.recurrence !== undefined) patch.recurrence = (input.recurrence ?? null) as TaskTemplateRecurrence | null;

  if (Object.keys(patch).length > 0) {
    await db.update(TT).set(patch).where(eq(TT.id, id));
  }
  return getTaskTemplate(actor, id);
}

export async function deleteTaskTemplate(actor: Actor, id: number): Promise<void> {
  const existing = await getTaskTemplate(actor, id);
  await assertCanManageTemplateScope(actor, existing.projectId);
  await db.delete(TT).where(eq(TT.id, id));
}

export async function applyTaskTemplate(
  actor: Actor,
  templateId: number,
  rawOpts: z.input<typeof applyTaskTemplateInput> = {},
): Promise<ApplyTemplateResult> {
  const opts = applyTaskTemplateInput.parse(rawOpts);
  const template = await getTaskTemplate(actor, templateId);

  let targetProjectId: number | null = null;
  if (opts.projectId !== undefined) {
    const p = await getProject(actor, opts.projectId);
    targetProjectId = p.id;
  } else if (template.projectId != null) {
    targetProjectId = template.projectId;
  } else if (template.recurrence?.projectId != null) {
    targetProjectId = template.recurrence.projectId;
  }
  if (!targetProjectId) {
    throw new ApiError("validation_failed", "Target projectId is required when applying an organization template");
  }
  if (!isProjectAllowedByScope(targetProjectId, actor.apiKeyScope)) {
    throw notFound("Project");
  }
  await assertCanEditContent(actor, targetProjectId);

  const baseDate = opts.baseDate ?? isoDate();
  const assigneeId = opts.assigneeId !== undefined ? opts.assigneeId : (template.recurrence?.assigneeId ?? null);

  return db.transaction((tx) =>
    applyTemplateItemsInTx(tx, template, {
      projectId: targetProjectId,
      baseDate,
      assigneeId,
      idempotencyPrefix: opts.idempotencyPrefix ?? null,
      actor: {
        id: actor.user.id,
        username: actor.user.username,
        displayName: actor.user.displayName,
      },
      viaAgent: actor.viaApiKey,
    }),
  );
}
