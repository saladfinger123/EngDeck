import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { ProposalDiffField, ProposalDiffPreview } from "@/db/schema";
import { checkAiPolicyViolation } from "@/lib/doc-engineering";
import { isProjectAllowedByScope, isProjectScopedKey } from "../api-key-scope";
import { isAdmin, type Actor } from "../auth";
import { ApiError, conflict, forbidden, notFound } from "../errors";
import { pageParams, userSummaryColumns, type UserSummary } from "./common";
import {
  appendDoc,
  appendDocInput,
  createDoc,
  createDocInput,
  getDoc,
  updateDoc,
  updateDocInput,
} from "./docs";
import { addTaskFollowUp, followUpInput } from "./follow-ups";
import { assertCanEditContent, assertCanManage, assertCanView, visibleProjectIds } from "./projects";
import { createTask, createTaskInput, updateTask, updateTaskInput } from "./tasks";

const P = schema.aiProposals;

export const PROPOSAL_OPERATIONS = [
  "create_task",
  "update_task",
  "add_follow_up",
  "create_doc",
  "update_doc",
  "append_doc",
] as const;
export type ProposalOperation = (typeof PROPOSAL_OPERATIONS)[number];

export const PROPOSAL_STATUSES = ["pending", "applied", "rejected", "failed", "withdrawn"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

const TEMP_ID_RE = /^\$[A-Za-z0-9_-]{1,60}$/;

export function isTempIdRef(value: unknown): value is string {
  return typeof value === "string" && TEMP_ID_RE.test(value.trim());
}

function isDollarPrefixed(value: unknown): value is string {
  return typeof value === "string" && value.trim().startsWith("$");
}

export const proposalItemInput = z.object({
  tempId: z
    .string()
    .trim()
    .regex(TEMP_ID_RE, "tempId must start with '$' and contain 1-60 alphanumeric, '-', or '_' characters")
    .optional(),
  operation: z.enum(PROPOSAL_OPERATIONS),
  targetRef: z.union([z.string().trim().min(1).max(120), z.number().int().positive()]).optional(),
  title: z.string().trim().min(1).max(300).optional(),
  payload: z.record(z.string(), z.unknown()),
});

export const submitProposalBatchInput = z.object({
  batchTitle: z.string().trim().min(1).max(200).optional(),
  dryRun: z.boolean().default(false),
  items: z.array(proposalItemInput).min(1).max(50),
});

export const listProposalsQuery = z.object({
  projectId: z.coerce.number().int().positive().optional(),
  project: z.string().trim().min(1).max(40).optional(),
  batchId: z.string().trim().min(1).max(64).optional(),
  status: z.enum(["pending", "applied", "rejected", "failed", "withdrawn", "all"]).default("pending"),
  proposerId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
});

export const reviewProposalInput = z.object({
  decision: z.enum(["approve", "reject"]),
  reviewNote: z.string().trim().max(1000).optional(),
});

export const reviewProposalBatchInput = z.object({
  batchId: z.string().trim().min(1).max(64),
  decision: z.enum(["approve", "reject"]),
  itemIds: z.array(z.number().int().positive()).min(1).max(50).optional(),
  reviewNote: z.string().trim().max(1000).optional(),
});

export type ProposalItemInput = z.infer<typeof proposalItemInput>;

export type ProposalDTO = {
  id: number;
  batchId: string;
  batchTitle: string | null;
  seq: number;
  tempId: string | null;
  projectId: number | null;
  project: { id: number; key: string; name: string } | null;
  proposerUserId: number | null;
  proposer: UserSummary | null;
  operation: ProposalOperation;
  targetRef: string | null;
  title: string;
  payload: Record<string, unknown>;
  diffPreview: ProposalDiffPreview | null;
  status: ProposalStatus;
  reviewNote: string | null;
  reviewedById: number | null;
  reviewedBy: UserSummary | null;
  reviewedAt: Date | null;
  resultRef: string | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DryRunProposalPreview = {
  seq: number;
  tempId: string | null;
  projectId: number | null;
  operation: ProposalOperation;
  targetRef: string | null;
  title: string;
  diffPreview: ProposalDiffPreview;
};

type TempEntityKind = "task" | "doc";

function rawTargetFromItem(item: {
  operation: ProposalOperation;
  targetRef?: string | number;
  payload: Record<string, unknown>;
}): string | number | undefined {
  if (item.targetRef !== undefined) return item.targetRef;
  if (item.operation === "update_task" || item.operation === "add_follow_up") {
    const t = item.payload.task ?? item.payload.taskRef;
    if (typeof t === "string" || typeof t === "number") return t;
  }
  if (item.operation === "update_doc" || item.operation === "append_doc") {
    const d = item.payload.docId ?? item.payload.id;
    if (typeof d === "string" || typeof d === "number") return d;
  }
  return undefined;
}

/**
 * Pure validator for intra-batch `$tempId` definitions and references.
 * Ensures `$tempId`s are unique, defined only by creating operations, referenced strictly
 * by later items (acyclic DAG order), and match the expected entity kind (`task` vs `doc`).
 */
export function validateProposalBatchRefs(
  items: ReadonlyArray<{
    tempId?: string;
    operation: ProposalOperation;
    targetRef?: string | number;
    payload: Record<string, unknown>;
  }>,
): Map<string, { index: number; kind: TempEntityKind }> {
  const defined = new Map<string, { index: number; kind: TempEntityKind }>();

  const checkTempRef = (ref: unknown, expectedKind: TempEntityKind, idx: number, fieldName: string) => {
    if (!isDollarPrefixed(ref)) return;
    const key = ref.trim();
    if (!TEMP_ID_RE.test(key)) {
      throw new ApiError("validation_failed", `Item #${idx + 1} has invalid $tempId reference '${key}' in ${fieldName}`);
    }
    const def = defined.get(key);
    if (!def) {
      throw new ApiError(
        "validation_failed",
        `Item #${idx + 1} references '${key}' in ${fieldName}, which must be defined by an earlier item in the same batch`,
      );
    }
    if (def.kind !== expectedKind) {
      throw new ApiError(
        "validation_failed",
        `Item #${idx + 1} references '${key}' (${def.kind}) in ${fieldName}, expected a ${expectedKind} reference`,
      );
    }
  };

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const target = rawTargetFromItem(item);

    if (item.tempId !== undefined) {
      const tid = item.tempId.trim();
      if (!TEMP_ID_RE.test(tid)) {
        throw new ApiError("validation_failed", `Item #${i + 1} has invalid tempId '${tid}'`);
      }
      if (item.operation !== "create_task" && item.operation !== "create_doc") {
        throw new ApiError(
          "validation_failed",
          `Item #${i + 1} (${item.operation}) cannot define tempId '${tid}'; only create_task and create_doc may define tempId`,
        );
      }
      if (defined.has(tid)) {
        throw new ApiError("validation_failed", `Duplicate tempId '${tid}' in batch`);
      }
    }

    switch (item.operation) {
      case "create_task": {
        checkTempRef(item.payload.parentId ?? item.payload.parent, "task", i, "parentId");
        break;
      }
      case "update_task": {
        checkTempRef(target, "task", i, "targetRef");
        checkTempRef(item.payload.parentId ?? item.payload.parent, "task", i, "parentId");
        break;
      }
      case "add_follow_up": {
        checkTempRef(target, "task", i, "targetRef");
        break;
      }
      case "create_doc": {
        checkTempRef(item.payload.parentId ?? item.payload.parent, "doc", i, "parentId");
        checkTempRef(item.payload.supersededByDocId, "doc", i, "supersededByDocId");
        break;
      }
      case "update_doc": {
        checkTempRef(target, "doc", i, "targetRef");
        checkTempRef(item.payload.parentId ?? item.payload.parent, "doc", i, "parentId");
        checkTempRef(item.payload.supersededByDocId, "doc", i, "supersededByDocId");
        break;
      }
      case "append_doc": {
        checkTempRef(target, "doc", i, "targetRef");
        break;
      }
    }

    if (item.tempId !== undefined) {
      const kind: TempEntityKind = item.operation === "create_task" ? "task" : "doc";
      defined.set(item.tempId.trim(), { index: i, kind });
    }
  }

  return defined;
}

function previewSnippet(v: unknown, maxLen = 220): unknown {
  if (typeof v !== "string") return v;
  const trimmed = v.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen)}… (${trimmed.length} chars)`;
}

/** Pure diff preview builder for proposals (used at submit/dryRun time and in unit tests). */
export function buildProposalDiffPreview(args: {
  operation: ProposalOperation;
  targetLabel: string;
  payload: Record<string, unknown>;
  beforeSnapshot?: Record<string, unknown> | null;
}): ProposalDiffPreview {
  const { operation, targetLabel, payload, beforeSnapshot } = args;
  const fields: ProposalDiffField[] = [];
  const skipKeys = new Set(["projectId", "project", "task", "taskRef", "docId", "id", "expectedUpdatedAt"]);

  if (operation === "create_task" || operation === "create_doc") {
    for (const [k, v] of Object.entries(payload)) {
      if (v === undefined || skipKeys.has(k)) continue;
      const formatted = k === "content" ? "[TipTap content]" : previewSnippet(v);
      fields.push({ field: k, before: null, after: formatted });
    }
    const titleText = typeof payload.title === "string" ? payload.title : targetLabel;
    return {
      operation,
      targetLabel,
      summary: operation === "create_task" ? `Create task: ${titleText}` : `Create doc: ${titleText}`,
      fields,
    };
  }

  if (operation === "add_follow_up") {
    for (const k of ["summary", "detail", "nextAction", "waitingOn", "nextFollowUpDate", "sourceRef"]) {
      if (payload[k] !== undefined) {
        fields.push({ field: k, before: null, after: previewSnippet(payload[k]) });
      }
    }
    return {
      operation,
      targetLabel,
      summary: `Add follow-up on ${targetLabel}: ${typeof payload.summary === "string" ? payload.summary : ""}`.trim(),
      fields,
    };
  }

  if (operation === "append_doc") {
    for (const k of ["heading", "separator", "markdown", "contentText", "changeNote"]) {
      if (payload[k] !== undefined) {
        fields.push({ field: k, before: null, after: previewSnippet(payload[k]) });
      }
    }
    if (payload.content !== undefined) {
      fields.push({ field: "content", before: null, after: "[TipTap nodes]" });
    }
    return {
      operation,
      targetLabel,
      summary: `Append to ${targetLabel}${typeof payload.heading === "string" && payload.heading ? ` (${payload.heading})` : ""}`,
      fields,
    };
  }

  // update_task / update_doc
  for (const [k, v] of Object.entries(payload)) {
    if (v === undefined || skipKeys.has(k)) continue;
    const afterVal = k === "content" ? "[TipTap content]" : previewSnippet(v);
    if (!beforeSnapshot) {
      fields.push({ field: k, before: "(deferred $tempId)", after: afterVal });
    } else {
      const beforeRaw = beforeSnapshot[k] ?? null;
      const beforeVal = k === "content" ? "[TipTap content]" : previewSnippet(beforeRaw);
      if (JSON.stringify(beforeRaw ?? null) !== JSON.stringify(v ?? null)) {
        fields.push({ field: k, before: beforeVal, after: afterVal });
      }
    }
  }
  const changedNames = fields.map((f) => f.field).slice(0, 4).join(", ");
  return {
    operation,
    targetLabel,
    summary:
      operation === "update_task"
        ? `Update ${targetLabel}${changedNames ? ` (${changedNames})` : ""}`
        : `Update ${targetLabel}${changedNames ? ` (${changedNames})` : ""}`,
    fields,
  };
}

async function resolveProjectByRef(ref: string | number): Promise<{ id: number; key: string; name: string; status: string }> {
  const where =
    typeof ref === "number" || /^\d+$/.test(String(ref))
      ? eq(schema.projects.id, Number(ref))
      : eq(schema.projects.key, String(ref).toUpperCase());
  const [proj] = await db
    .select({
      id: schema.projects.id,
      key: schema.projects.key,
      name: schema.projects.name,
      status: schema.projects.status,
    })
    .from(schema.projects)
    .where(where);
  if (!proj) throw notFound("Project");
  return proj;
}

async function resolveExistingTaskByRef(ref: string | number) {
  let id: number;
  if (typeof ref === "number" || /^\d+$/.test(String(ref))) {
    id = Number(ref);
  } else {
    const m = String(ref).match(/^([A-Za-z][A-Za-z0-9]*)-(\d+)$/);
    if (!m) throw notFound("Task");
    const [hit] = await db
      .select({ id: schema.tasks.id })
      .from(schema.tasks)
      .innerJoin(schema.projects, eq(schema.projects.id, schema.tasks.projectId))
      .where(and(eq(schema.projects.key, m[1].toUpperCase()), eq(schema.tasks.number, Number(m[2])), isNull(schema.tasks.deletedAt)));
    if (!hit) throw notFound("Task");
    id = hit.id;
  }
  const [row] = await db
    .select({
      task: schema.tasks,
      projectKey: schema.projects.key,
    })
    .from(schema.tasks)
    .innerJoin(schema.projects, eq(schema.projects.id, schema.tasks.projectId))
    .where(and(eq(schema.tasks.id, id), isNull(schema.tasks.deletedAt)));
  if (!row) throw notFound("Task");
  return { ...row.task, key: `${row.projectKey}-${row.task.number}` };
}

function stripTempKeysForZod(payload: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const clone = { ...payload };
  for (const k of keys) {
    if (isDollarPrefixed(clone[k])) {
      delete clone[k];
    }
  }
  return clone;
}

function defaultProposalTitle(op: ProposalOperation, targetLabel: string, payload: Record<string, unknown>): string {
  if (typeof payload.title === "string" && payload.title.trim()) {
    return `${op}: ${payload.title.trim()}`.slice(0, 300);
  }
  if (typeof payload.summary === "string" && payload.summary.trim()) {
    return `${op} (${targetLabel}): ${payload.summary.trim()}`.slice(0, 300);
  }
  return `${op} (${targetLabel})`.slice(0, 300);
}

async function validateAndPreviewItem(
  actor: Actor,
  item: ProposalItemInput,
  seq: number,
  tempMeta: Map<string, { projectId: number | null; scope?: string; departmentId?: number | null; label: string }>,
): Promise<{
  seq: number;
  tempId: string | null;
  projectId: number | null;
  operation: ProposalOperation;
  targetRef: string | null;
  title: string;
  normalizedPayload: Record<string, unknown>;
  diffPreview: ProposalDiffPreview;
}> {
  const payload = { ...item.payload };
  const target = rawTargetFromItem(item);
  const targetRefStr = target !== undefined ? String(target).trim() : null;

  if (item.operation === "create_task") {
    let projectId = typeof payload.projectId === "number" ? payload.projectId : undefined;
    if (projectId == null && (typeof payload.project === "string" || typeof payload.project === "number")) {
      const p = await resolveProjectByRef(payload.project);
      projectId = p.id;
    }
    if (!projectId) {
      throw new ApiError("validation_failed", `Item #${seq + 1} (create_task) requires projectId or project`);
    }
    await assertCanEditContent(actor, projectId);
    const proj = await resolveProjectByRef(projectId);

    const rawParent = payload.parentId ?? payload.parent;
    const forZod = stripTempKeysForZod({ ...payload, projectId }, ["parentId", "parent"]);
    delete forZod.project;
    if (typeof forZod.parent === "string" || typeof forZod.parent === "number") {
      const parentTask = await resolveExistingTaskByRef(forZod.parent);
      if (parentTask.projectId !== projectId) {
        throw new ApiError("bad_request", `Parent task ${parentTask.key} must belong to project ${proj.key}`);
      }
      forZod.parentId = parentTask.id;
      delete forZod.parent;
    }
    if (isDollarPrefixed(rawParent)) {
      const parentMeta = tempMeta.get(rawParent.trim());
      if (parentMeta && parentMeta.projectId !== projectId) {
        throw new ApiError("bad_request", `Item #${seq + 1} parent ${rawParent} belongs to a different project`);
      }
    }
    createTaskInput.parse(forZod);

    // Keep original $tempId in stored payload if parent was $tempId
    const storedPayload = { ...forZod };
    if (isDollarPrefixed(rawParent)) {
      storedPayload.parentId = rawParent.trim();
    }
    const tid = item.tempId?.trim() ?? null;
    const label = tid ? `${proj.key} (${tid})` : proj.key;
    if (tid) {
      tempMeta.set(tid, { projectId, label: `${tid}: ${String(forZod.title)}` });
    }
    const title = item.title ?? defaultProposalTitle(item.operation, label, storedPayload);
    return {
      seq,
      tempId: tid,
      projectId,
      operation: item.operation,
      targetRef: null,
      title,
      normalizedPayload: storedPayload,
      diffPreview: buildProposalDiffPreview({ operation: item.operation, targetLabel: label, payload: storedPayload }),
    };
  }

  if (item.operation === "update_task") {
    if (!targetRefStr) {
      throw new ApiError("validation_failed", `Item #${seq + 1} (update_task) requires targetRef`);
    }
    const rawParent = payload.parentId ?? payload.parent;
    const forZod = stripTempKeysForZod(payload, ["parentId", "parent"]);
    delete forZod.task;
    delete forZod.taskRef;

    let projectId: number;
    let targetLabel: string;
    let beforeSnapshot: Record<string, unknown> | null = null;

    if (isDollarPrefixed(targetRefStr)) {
      const meta = tempMeta.get(targetRefStr);
      if (!meta || meta.projectId == null) {
        throw new ApiError("validation_failed", `Unknown task tempId '${targetRefStr}'`);
      }
      projectId = meta.projectId;
      targetLabel = meta.label;
    } else {
      const existing = await resolveExistingTaskByRef(targetRefStr);
      await assertCanEditContent(actor, existing.projectId);
      projectId = existing.projectId;
      targetLabel = `${existing.key} ${existing.title}`;
      beforeSnapshot = { ...existing };
    }

    if (typeof forZod.parent === "string" || typeof forZod.parent === "number") {
      const parentTask = await resolveExistingTaskByRef(forZod.parent);
      if (parentTask.projectId !== projectId) {
        throw new ApiError("bad_request", `Parent task ${parentTask.key} must belong to the same project`);
      }
      forZod.parentId = parentTask.id;
      delete forZod.parent;
    }
    if (isDollarPrefixed(rawParent)) {
      const parentMeta = tempMeta.get(rawParent.trim());
      if (parentMeta && parentMeta.projectId !== projectId) {
        throw new ApiError("bad_request", `Parent ${rawParent} belongs to a different project`);
      }
    }
    updateTaskInput.parse(forZod);

    const storedPayload = { ...forZod };
    if (isDollarPrefixed(rawParent)) {
      storedPayload.parentId = rawParent.trim();
    }
    const title = item.title ?? defaultProposalTitle(item.operation, targetLabel, storedPayload);
    return {
      seq,
      tempId: null,
      projectId,
      operation: item.operation,
      targetRef: targetRefStr,
      title,
      normalizedPayload: storedPayload,
      diffPreview: buildProposalDiffPreview({
        operation: item.operation,
        targetLabel,
        payload: storedPayload,
        beforeSnapshot,
      }),
    };
  }

  if (item.operation === "add_follow_up") {
    if (!targetRefStr) {
      throw new ApiError("validation_failed", `Item #${seq + 1} (add_follow_up) requires targetRef`);
    }
    const forZod = { ...payload };
    delete forZod.task;
    delete forZod.taskRef;
    followUpInput.parse(forZod);

    let projectId: number;
    let targetLabel: string;
    if (isDollarPrefixed(targetRefStr)) {
      const meta = tempMeta.get(targetRefStr);
      if (!meta || meta.projectId == null) {
        throw new ApiError("validation_failed", `Unknown task tempId '${targetRefStr}'`);
      }
      projectId = meta.projectId;
      targetLabel = meta.label;
    } else {
      const existing = await resolveExistingTaskByRef(targetRefStr);
      await assertCanEditContent(actor, existing.projectId);
      projectId = existing.projectId;
      targetLabel = `${existing.key} ${existing.title}`;
    }

    const title = item.title ?? defaultProposalTitle(item.operation, targetLabel, forZod);
    return {
      seq,
      tempId: null,
      projectId,
      operation: item.operation,
      targetRef: targetRefStr,
      title,
      normalizedPayload: forZod,
      diffPreview: buildProposalDiffPreview({ operation: item.operation, targetLabel, payload: forZod }),
    };
  }

  if (item.operation === "create_doc") {
    const rawParent = payload.parentId ?? payload.parent;
    const rawSuperseded = payload.supersededByDocId;
    const forZod = stripTempKeysForZod(payload, ["parentId", "parent", "supersededByDocId"]);
    delete forZod.project;
    if (forZod.projectId == null && (typeof payload.project === "string" || typeof payload.project === "number")) {
      const p = await resolveProjectByRef(payload.project);
      forZod.projectId = p.id;
      forZod.scope = "project";
    }
    const parsed = createDocInput.parse(forZod);

    let scope = parsed.scope;
    let projectId = parsed.projectId ?? null;
    let departmentId = parsed.departmentId ?? null;

    if (isDollarPrefixed(rawParent)) {
      const parentMeta = tempMeta.get(rawParent.trim());
      if (!parentMeta) throw new ApiError("validation_failed", `Unknown doc tempId '${rawParent}'`);
      scope = (parentMeta.scope as typeof scope) ?? scope;
      projectId = parentMeta.projectId;
      departmentId = parentMeta.departmentId ?? null;
    } else if (parsed.parentId) {
      const parentDoc = await getDoc(actor, parsed.parentId);
      scope = parentDoc.scope;
      projectId = parentDoc.projectId ?? null;
      departmentId = parentDoc.departmentId ?? null;
    }

    if (scope === "project") {
      if (!projectId) throw new ApiError("validation_failed", `Item #${seq + 1} (create_doc) requires projectId for project scope`);
      await assertCanEditContent(actor, projectId);
    } else if (isProjectScopedKey(actor.apiKeyScope)) {
      throw forbidden("Project-scoped API keys can only propose documents in their allowed projects");
    }

    const storedPayload = { ...forZod };
    if (isDollarPrefixed(rawParent)) storedPayload.parentId = rawParent.trim();
    if (isDollarPrefixed(rawSuperseded)) storedPayload.supersededByDocId = rawSuperseded.trim();

    const tid = item.tempId?.trim() ?? null;
    const label = tid ? `${scope} (${tid})` : scope;
    if (tid) {
      tempMeta.set(tid, { projectId, scope, departmentId, label: `${tid}: ${parsed.title}` });
    }
    const title = item.title ?? defaultProposalTitle(item.operation, label, storedPayload);
    return {
      seq,
      tempId: tid,
      projectId,
      operation: item.operation,
      targetRef: null,
      title,
      normalizedPayload: storedPayload,
      diffPreview: buildProposalDiffPreview({ operation: item.operation, targetLabel: label, payload: storedPayload }),
    };
  }

  if (item.operation === "update_doc") {
    if (!targetRefStr) {
      throw new ApiError("validation_failed", `Item #${seq + 1} (update_doc) requires targetRef`);
    }
    const rawParent = payload.parentId ?? payload.parent;
    const rawSuperseded = payload.supersededByDocId;
    const forZod = stripTempKeysForZod(payload, ["parentId", "parent", "supersededByDocId"]);
    delete forZod.docId;
    delete forZod.id;
    updateDocInput.parse(forZod);

    let projectId: number | null = null;
    let targetLabel: string;
    let beforeSnapshot: Record<string, unknown> | null = null;

    if (isDollarPrefixed(targetRefStr)) {
      const meta = tempMeta.get(targetRefStr);
      if (!meta) throw new ApiError("validation_failed", `Unknown doc tempId '${targetRefStr}'`);
      projectId = meta.projectId;
      targetLabel = meta.label;
    } else {
      const docId = Number(targetRefStr);
      if (!Number.isInteger(docId) || docId <= 0) throw new ApiError("bad_request", "Invalid document id");
      const doc = await getDoc(actor, docId);
      if (doc.scope === "project" && doc.projectId != null) {
        await assertCanEditContent(actor, doc.projectId);
      } else if (isProjectScopedKey(actor.apiKeyScope)) {
        throw forbidden("Project-scoped API keys cannot propose edits to non-project documents");
      }
      const violation = checkAiPolicyViolation(actor.viaApiKey, doc.aiPolicy, "update");
      if (violation) throw forbidden(violation);
      projectId = doc.projectId ?? null;
      targetLabel = doc.docNo ? `${doc.docNo} ${doc.title}` : `#${doc.id} ${doc.title}`;
      beforeSnapshot = {
        title: doc.title,
        docNo: doc.docNo,
        docType: doc.docType,
        discipline: doc.discipline,
        revision: doc.revision,
        docStatus: doc.docStatus,
        sourceParty: doc.sourceParty,
        effectiveDate: doc.effectiveDate,
        pinnedForAi: doc.pinnedForAi,
        aiPolicy: doc.aiPolicy,
        parentId: doc.parentId,
        supersededByDocId: doc.supersededByDocId,
      };
    }

    const storedPayload = { ...forZod };
    if (isDollarPrefixed(rawParent)) storedPayload.parentId = rawParent.trim();
    if (isDollarPrefixed(rawSuperseded)) storedPayload.supersededByDocId = rawSuperseded.trim();

    const title = item.title ?? defaultProposalTitle(item.operation, targetLabel, storedPayload);
    return {
      seq,
      tempId: null,
      projectId,
      operation: item.operation,
      targetRef: targetRefStr,
      title,
      normalizedPayload: storedPayload,
      diffPreview: buildProposalDiffPreview({
        operation: item.operation,
        targetLabel,
        payload: storedPayload,
        beforeSnapshot,
      }),
    };
  }

  // append_doc
  if (!targetRefStr) {
    throw new ApiError("validation_failed", `Item #${seq + 1} (append_doc) requires targetRef`);
  }
  const forZod = { ...payload };
  delete forZod.docId;
  delete forZod.id;
  appendDocInput.parse(forZod);

  let projectId: number | null = null;
  let targetLabel: string;
  if (isDollarPrefixed(targetRefStr)) {
    const meta = tempMeta.get(targetRefStr);
    if (!meta) throw new ApiError("validation_failed", `Unknown doc tempId '${targetRefStr}'`);
    projectId = meta.projectId;
    targetLabel = meta.label;
  } else {
    const docId = Number(targetRefStr);
    if (!Number.isInteger(docId) || docId <= 0) throw new ApiError("bad_request", "Invalid document id");
    const doc = await getDoc(actor, docId);
    if (doc.scope === "project" && doc.projectId != null) {
      await assertCanEditContent(actor, doc.projectId);
    } else if (isProjectScopedKey(actor.apiKeyScope)) {
      throw forbidden("Project-scoped API keys cannot propose edits to non-project documents");
    }
    const violation = checkAiPolicyViolation(actor.viaApiKey, doc.aiPolicy, "append");
    if (violation) throw forbidden(violation);
    projectId = doc.projectId ?? null;
    targetLabel = doc.docNo ? `${doc.docNo} ${doc.title}` : `#${doc.id} ${doc.title}`;
  }

  const title = item.title ?? defaultProposalTitle(item.operation, targetLabel, forZod);
  return {
    seq,
    tempId: null,
    projectId,
    operation: item.operation,
    targetRef: targetRefStr,
    title,
    normalizedPayload: forZod,
    diffPreview: buildProposalDiffPreview({ operation: item.operation, targetLabel, payload: forZod }),
  };
}

async function hydrateProposals(rows: (typeof P.$inferSelect)[]): Promise<ProposalDTO[]> {
  if (rows.length === 0) return [];
  const projectIds = [...new Set(rows.map((r) => r.projectId).filter((v): v is number => v != null))];
  const userIds = [
    ...new Set(
      rows
        .flatMap((r) => [r.proposerUserId, r.reviewedById])
        .filter((v): v is number => v != null),
    ),
  ];

  const [projRows, userRows] = await Promise.all([
    projectIds.length
      ? db
          .select({ id: schema.projects.id, key: schema.projects.key, name: schema.projects.name })
          .from(schema.projects)
          .where(inArray(schema.projects.id, projectIds))
      : Promise.resolve([]),
    userIds.length
      ? db.select(userSummaryColumns).from(schema.users).where(inArray(schema.users.id, userIds))
      : Promise.resolve([]),
  ]);

  const projMap = new Map(projRows.map((p) => [p.id, p]));
  const userMap = new Map(userRows.map((u) => [u.id, u]));

  return rows.map((r) => ({
    id: r.id,
    batchId: r.batchId,
    batchTitle: r.batchTitle ?? null,
    seq: r.seq,
    tempId: r.tempId ?? null,
    projectId: r.projectId ?? null,
    project: r.projectId != null ? (projMap.get(r.projectId) ?? null) : null,
    proposerUserId: r.proposerUserId ?? null,
    proposer: r.proposerUserId != null ? (userMap.get(r.proposerUserId) ?? null) : null,
    operation: r.operation as ProposalOperation,
    targetRef: r.targetRef ?? null,
    title: r.title,
    payload: r.payload,
    diffPreview: r.diffPreview ?? null,
    status: r.status as ProposalStatus,
    reviewNote: r.reviewNote ?? null,
    reviewedById: r.reviewedById ?? null,
    reviewedBy: r.reviewedById != null ? (userMap.get(r.reviewedById) ?? null) : null,
    reviewedAt: r.reviewedAt ?? null,
    resultRef: r.resultRef ?? null,
    errorMessage: r.errorMessage ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));
}

export async function submitProposalBatch(
  actor: Actor,
  rawInput: z.input<typeof submitProposalBatchInput>,
): Promise<
  | { dryRun: true; batchId: null; batchTitle: string | null; items: DryRunProposalPreview[] }
  | { dryRun: false; batchId: string; batchTitle: string | null; items: ProposalDTO[] }
> {
  if (actor.apiKeyScope?.mode === "read_only") {
    throw forbidden("Read-only API keys cannot submit proposals");
  }
  const input = submitProposalBatchInput.parse(rawInput);
  validateProposalBatchRefs(input.items);

  const tempMeta = new Map<string, { projectId: number | null; scope?: string; departmentId?: number | null; label: string }>();
  const prepared: Awaited<ReturnType<typeof validateAndPreviewItem>>[] = [];
  for (let i = 0; i < input.items.length; i++) {
    prepared.push(await validateAndPreviewItem(actor, input.items[i], i, tempMeta));
  }

  if (input.dryRun) {
    return {
      dryRun: true,
      batchId: null,
      batchTitle: input.batchTitle ?? null,
      items: prepared.map((p) => ({
        seq: p.seq,
        tempId: p.tempId,
        projectId: p.projectId,
        operation: p.operation,
        targetRef: p.targetRef,
        title: p.title,
        diffPreview: p.diffPreview,
      })),
    };
  }

  const batchId = `prop_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const inserted = await db.transaction(async (tx) =>
    tx
      .insert(P)
      .values(
        prepared.map((p) => ({
          batchId,
          batchTitle: input.batchTitle ?? null,
          seq: p.seq,
          tempId: p.tempId,
          projectId: p.projectId,
          proposerUserId: actor.user.id,
          operation: p.operation,
          targetRef: p.targetRef,
          title: p.title,
          payload: p.normalizedPayload,
          diffPreview: p.diffPreview,
          status: "pending",
        })),
      )
      .returning(),
  );

  return {
    dryRun: false,
    batchId,
    batchTitle: input.batchTitle ?? null,
    items: await hydrateProposals(inserted),
  };
}

export async function listProposals(
  actor: Actor,
  rawQuery: z.input<typeof listProposalsQuery> = {},
): Promise<{ items: ProposalDTO[]; total: number; pendingCount: number; page: number; pageSize: number }> {
  const query = listProposalsQuery.parse(rawQuery);
  const { limit, offset, page, pageSize } = pageParams(query.page, query.pageSize);

  const baseFilters: SQL[] = [];
  let projectId = query.projectId;
  if (projectId == null && query.project) {
    projectId = (await resolveProjectByRef(query.project)).id;
  }

  if (projectId != null) {
    await assertCanView(actor, projectId);
    baseFilters.push(eq(P.projectId, projectId));
  } else {
    const visible = await visibleProjectIds(actor);
    const scopedKey = isProjectScopedKey(actor.apiKeyScope);
    if (visible !== null) {
      if (visible.length === 0) {
        if (scopedKey) {
          return { items: [], total: 0, pendingCount: 0, page, pageSize };
        }
        baseFilters.push(isNull(P.projectId));
      } else {
        baseFilters.push(scopedKey ? inArray(P.projectId, visible) : or(isNull(P.projectId), inArray(P.projectId, visible))!);
      }
    }
  }

  if (query.batchId) baseFilters.push(eq(P.batchId, query.batchId));
  if (query.proposerId) baseFilters.push(eq(P.proposerUserId, query.proposerId));

  const statusFilters = [...baseFilters];
  if (query.status !== "all") statusFilters.push(eq(P.status, query.status));

  const pendingFilters = [...baseFilters, eq(P.status, "pending")];

  const [rows, [{ total }], [{ pendingCount }]] = await Promise.all([
    db
      .select()
      .from(P)
      .where(statusFilters.length ? and(...statusFilters) : undefined)
      .orderBy(desc(P.createdAt), asc(P.seq), asc(P.id))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: count() })
      .from(P)
      .where(statusFilters.length ? and(...statusFilters) : undefined),
    db
      .select({ pendingCount: count() })
      .from(P)
      .where(pendingFilters.length ? and(...pendingFilters) : undefined),
  ]);

  return {
    items: await hydrateProposals(rows),
    total: Number(total ?? 0),
    pendingCount: Number(pendingCount ?? 0),
    page,
    pageSize,
  };
}

export async function getProposal(actor: Actor, id: number): Promise<ProposalDTO> {
  const [row] = await db.select().from(P).where(eq(P.id, id));
  if (!row) throw notFound("Proposal");
  if (row.projectId != null) {
    await assertCanView(actor, row.projectId);
  } else if (isProjectScopedKey(actor.apiKeyScope)) {
    throw notFound("Proposal");
  }
  const [dto] = await hydrateProposals([row]);
  return dto;
}

async function assertCanReviewProposal(actor: Actor, proposal: typeof P.$inferSelect, decision: "approve" | "reject") {
  if (actor.apiKeyScope?.mode === "read_only") {
    throw forbidden("Read-only API keys cannot review proposals");
  }
  if (proposal.projectId != null) {
    if (!isProjectAllowedByScope(proposal.projectId, actor.apiKeyScope)) throw notFound("Proposal");
    await assertCanManage(actor, proposal.projectId);
    if (decision === "approve") {
      const [proj] = await db
        .select({ status: schema.projects.status })
        .from(schema.projects)
        .where(eq(schema.projects.id, proposal.projectId));
      if (!proj) throw notFound("Project");
      if (proj.status === "archived") throw conflict("Archived projects are read-only");
    }
    return;
  }
  if (!isAdmin(actor)) {
    throw forbidden("Only global administrators can review non-project document proposals");
  }
}

export async function withdrawProposal(actor: Actor, id: number): Promise<ProposalDTO> {
  const [existing] = await db.select().from(P).where(eq(P.id, id));
  if (!existing) throw notFound("Proposal");
  if (existing.projectId != null) {
    await assertCanView(actor, existing.projectId);
  } else if (isProjectScopedKey(actor.apiKeyScope)) {
    throw notFound("Proposal");
  }
  const isProposer = existing.proposerUserId === actor.user.id;
  if (!isProposer) {
    if (existing.projectId != null) {
      await assertCanManage(actor, existing.projectId);
    } else if (!isAdmin(actor)) {
      throw forbidden("Only the proposer or an administrator can withdraw this proposal");
    }
  }
  if (existing.status !== "pending") {
    throw conflict(`Cannot withdraw a proposal with status '${existing.status}'`);
  }
  const [updated] = await db
    .update(P)
    .set({ status: "withdrawn" })
    .where(and(eq(P.id, id), eq(P.status, "pending")))
    .returning();
  if (!updated) throw conflict("Proposal status changed; refresh and retry");
  const [dto] = await hydrateProposals([updated]);
  return dto;
}

type ResolvedTempEntry = { ref: string; numericId: number; kind: TempEntityKind };

async function loadAppliedTempMapForBatch(batchId: string): Promise<Map<string, ResolvedTempEntry>> {
  const rows = await db
    .select()
    .from(P)
    .where(and(eq(P.batchId, batchId), eq(P.status, "applied")))
    .orderBy(asc(P.seq), asc(P.id));

  const map = new Map<string, ResolvedTempEntry>();
  for (const r of rows) {
    if (!r.tempId || !r.resultRef) continue;
    if (r.operation === "create_task") {
      try {
        const task = await resolveExistingTaskByRef(r.resultRef);
        map.set(r.tempId, { ref: task.key, numericId: task.id, kind: "task" });
      } catch {
        // Ignore deleted task
      }
    } else if (r.operation === "create_doc") {
      const m = r.resultRef.match(/^doc:(\d+)$/);
      if (m) {
        map.set(r.tempId, { ref: m[1], numericId: Number(m[1]), kind: "doc" });
      }
    }
  }
  return map;
}

function resolveTempRef(
  value: unknown,
  tempMap: Map<string, ResolvedTempEntry>,
  expectedKind: TempEntityKind,
): ResolvedTempEntry | null {
  if (!isDollarPrefixed(value)) return null;
  const entry = tempMap.get(value.trim());
  if (!entry || entry.kind !== expectedKind) {
    throw new ApiError("conflict", `Prerequisite proposal '${value.trim()}' has not been applied yet`);
  }
  return entry;
}

async function executeProposalItem(
  actor: Actor,
  proposal: typeof P.$inferSelect,
  tempMap: Map<string, ResolvedTempEntry>,
): Promise<{ resultRef: string; resolvedEntry?: ResolvedTempEntry }> {
  const op = proposal.operation as ProposalOperation;
  const payload = { ...proposal.payload };

  if (op === "create_task") {
    if (isDollarPrefixed(payload.parentId)) {
      const parent = resolveTempRef(payload.parentId, tempMap, "task");
      payload.parentId = parent!.numericId;
    }
    const parsed = createTaskInput.parse(payload);
    const created = await createTask(actor, parsed);
    return {
      resultRef: created.key,
      resolvedEntry: { ref: created.key, numericId: created.id, kind: "task" },
    };
  }

  if (op === "update_task") {
    let target: string | number = proposal.targetRef ?? "";
    if (isDollarPrefixed(target)) {
      const resolved = resolveTempRef(target, tempMap, "task");
      target = resolved!.ref;
    }
    if (isDollarPrefixed(payload.parentId)) {
      const parent = resolveTempRef(payload.parentId, tempMap, "task");
      payload.parentId = parent!.numericId;
    }
    const parsed = updateTaskInput.parse(payload);
    const updated = await updateTask(actor, target, parsed);
    return { resultRef: updated.key };
  }

  if (op === "add_follow_up") {
    let target: string | number = proposal.targetRef ?? "";
    if (isDollarPrefixed(target)) {
      const resolved = resolveTempRef(target, tempMap, "task");
      target = resolved!.ref;
    }
    const parsed = followUpInput.parse(payload);
    const created = await addTaskFollowUp(actor, target, parsed);
    return { resultRef: `followUp:${created.id}` };
  }

  if (op === "create_doc") {
    if (isDollarPrefixed(payload.parentId)) {
      const parent = resolveTempRef(payload.parentId, tempMap, "doc");
      payload.parentId = parent!.numericId;
    }
    if (isDollarPrefixed(payload.supersededByDocId)) {
      const sup = resolveTempRef(payload.supersededByDocId, tempMap, "doc");
      payload.supersededByDocId = sup!.numericId;
    }
    const parsed = createDocInput.parse(payload);
    const created = await createDoc(actor, parsed);
    return {
      resultRef: `doc:${created.id}`,
      resolvedEntry: { ref: String(created.id), numericId: created.id, kind: "doc" },
    };
  }

  if (op === "update_doc") {
    let docId: number;
    if (isDollarPrefixed(proposal.targetRef)) {
      docId = resolveTempRef(proposal.targetRef, tempMap, "doc")!.numericId;
    } else {
      docId = Number(proposal.targetRef);
    }
    if (isDollarPrefixed(payload.parentId)) {
      payload.parentId = resolveTempRef(payload.parentId, tempMap, "doc")!.numericId;
    }
    if (isDollarPrefixed(payload.supersededByDocId)) {
      payload.supersededByDocId = resolveTempRef(payload.supersededByDocId, tempMap, "doc")!.numericId;
    }
    const parsed = updateDocInput.parse(payload);
    const updated = await updateDoc(actor, docId, parsed);
    return { resultRef: `doc:${updated.id}` };
  }

  if (op === "append_doc") {
    let docId: number;
    if (isDollarPrefixed(proposal.targetRef)) {
      docId = resolveTempRef(proposal.targetRef, tempMap, "doc")!.numericId;
    } else {
      docId = Number(proposal.targetRef);
    }
    const parsed = appendDocInput.parse(payload);
    const updated = await appendDoc(actor, docId, parsed);
    return { resultRef: `doc:${updated.id}` };
  }

  throw new ApiError("bad_request", `Unsupported proposal operation '${op}'`);
}

export async function reviewProposal(
  actor: Actor,
  id: number,
  rawInput: z.input<typeof reviewProposalInput>,
): Promise<ProposalDTO> {
  const input = reviewProposalInput.parse(rawInput);
  const [proposal] = await db.select().from(P).where(eq(P.id, id));
  if (!proposal) throw notFound("Proposal");
  await assertCanReviewProposal(actor, proposal, input.decision);
  if (proposal.status !== "pending") {
    throw conflict(`Proposal has already been processed (${proposal.status})`);
  }

  const now = new Date();
  if (input.decision === "reject") {
    const [updated] = await db
      .update(P)
      .set({
        status: "rejected",
        reviewNote: input.reviewNote ?? null,
        reviewedById: actor.user.id,
        reviewedAt: now,
      })
      .where(and(eq(P.id, id), eq(P.status, "pending")))
      .returning();
    if (!updated) throw conflict("Proposal status changed; refresh and retry");
    const [dto] = await hydrateProposals([updated]);
    return dto;
  }

  const tempMap = await loadAppliedTempMapForBatch(proposal.batchId);
  // Pre-validate unresolved $tempId dependency before mutating status
  if (isDollarPrefixed(proposal.targetRef)) {
    const expectedKind: TempEntityKind =
      proposal.operation === "update_doc" || proposal.operation === "append_doc" ? "doc" : "task";
    resolveTempRef(proposal.targetRef, tempMap, expectedKind);
  }
  if (isDollarPrefixed(proposal.payload.parentId)) {
    const expectedKind: TempEntityKind =
      proposal.operation === "create_doc" || proposal.operation === "update_doc" ? "doc" : "task";
    resolveTempRef(proposal.payload.parentId, tempMap, expectedKind);
  }

  // Atomically claim pending proposal to prevent double execution
  const [claimed] = await db
    .update(P)
    .set({ status: "applying" })
    .where(and(eq(P.id, id), eq(P.status, "pending")))
    .returning();
  if (!claimed) throw conflict("Proposal status changed; refresh and retry");

  try {
    const { resultRef } = await executeProposalItem(actor, claimed, tempMap);
    const [applied] = await db
      .update(P)
      .set({
        status: "applied",
        resultRef,
        errorMessage: null,
        reviewNote: input.reviewNote ?? null,
        reviewedById: actor.user.id,
        reviewedAt: now,
      })
      .where(eq(P.id, id))
      .returning();
    const [dto] = await hydrateProposals([applied]);
    return dto;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const [failed] = await db
      .update(P)
      .set({
        status: "failed",
        errorMessage: msg.slice(0, 2000),
        reviewNote: input.reviewNote ?? null,
        reviewedById: actor.user.id,
        reviewedAt: now,
      })
      .where(eq(P.id, id))
      .returning();
    const [dto] = await hydrateProposals([failed]);
    return dto;
  }
}

export async function reviewProposalBatch(
  actor: Actor,
  rawInput: z.input<typeof reviewProposalBatchInput>,
): Promise<{
  batchId: string;
  summary: { applied: number; rejected: number; failed: number };
  items: ProposalDTO[];
}> {
  const input = reviewProposalBatchInput.parse(rawInput);
  const filters: SQL[] = [eq(P.batchId, input.batchId), eq(P.status, "pending")];
  if (input.itemIds?.length) {
    filters.push(inArray(P.id, input.itemIds));
  }

  const pendingRows = await db
    .select()
    .from(P)
    .where(and(...filters))
    .orderBy(asc(P.seq), asc(P.id));

  if (pendingRows.length === 0) {
    throw notFound("Pending proposals in batch");
  }

  for (const row of pendingRows) {
    await assertCanReviewProposal(actor, row, input.decision);
  }

  const now = new Date();
  if (input.decision === "reject") {
    const ids = pendingRows.map((r) => r.id);
    const updated = await db
      .update(P)
      .set({
        status: "rejected",
        reviewNote: input.reviewNote ?? null,
        reviewedById: actor.user.id,
        reviewedAt: now,
      })
      .where(and(inArray(P.id, ids), eq(P.status, "pending")))
      .returning();
    updated.sort((a, b) => a.seq - b.seq || a.id - b.id);
    return {
      batchId: input.batchId,
      summary: { applied: 0, rejected: updated.length, failed: 0 },
      items: await hydrateProposals(updated),
    };
  }

  const tempMap = await loadAppliedTempMapForBatch(input.batchId);
  const resultRows: (typeof P.$inferSelect)[] = [];
  let appliedCount = 0;
  let failedCount = 0;

  for (const row of pendingRows) {
    const [claimed] = await db
      .update(P)
      .set({ status: "applying" })
      .where(and(eq(P.id, row.id), eq(P.status, "pending")))
      .returning();
    if (!claimed) continue;

    try {
      const { resultRef, resolvedEntry } = await executeProposalItem(actor, claimed, tempMap);
      if (claimed.tempId && resolvedEntry) {
        tempMap.set(claimed.tempId, resolvedEntry);
      }
      const [applied] = await db
        .update(P)
        .set({
          status: "applied",
          resultRef,
          errorMessage: null,
          reviewNote: input.reviewNote ?? null,
          reviewedById: actor.user.id,
          reviewedAt: now,
        })
        .where(eq(P.id, claimed.id))
        .returning();
      resultRows.push(applied);
      appliedCount++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const [failed] = await db
        .update(P)
        .set({
          status: "failed",
          errorMessage: msg.slice(0, 2000),
          reviewNote: input.reviewNote ?? null,
          reviewedById: actor.user.id,
          reviewedAt: now,
        })
        .where(eq(P.id, claimed.id))
        .returning();
      resultRows.push(failed);
      failedCount++;
    }
  }

  return {
    batchId: input.batchId,
    summary: { applied: appliedCount, rejected: 0, failed: failedCount },
    items: await hydrateProposals(resultRows),
  };
}
