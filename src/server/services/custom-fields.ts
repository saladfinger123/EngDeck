import "server-only";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { FieldChange } from "@/db/schema";
import { isAdmin, type Actor } from "../auth";
import { ApiError, conflict, forbidden, notFound } from "../errors";
import { logChange } from "./common";
import { assertCanView } from "./projects";
import { slugKey } from "./task-config";
import { taskIdFor } from "./tasks";

const F = schema.customFieldDefs;
export const CUSTOM_FIELD_TYPES = schema.customFieldType.enumValues;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

const option = z.object({
  value: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(80),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

export const customFieldInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    key: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{0,59}$/)
      .optional(),
    type: z.enum(CUSTOM_FIELD_TYPES),
    options: z.array(option).max(100).nullish(),
    required: z.boolean().default(false),
    projectId: z.number().int().positive().nullish(),
  })
  .refine((v) => !["select", "multi_select"].includes(v.type) || (v.options?.length ?? 0) > 0, {
    message: "Add at least one option",
    path: ["options"],
  });
export const updateCustomFieldInput = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  options: z.array(option).max(100).nullish(),
  required: z.boolean().optional(),
});
export const setCustomFieldsInput = z.object({ values: z.record(z.string(), z.unknown()) });

const selectDef = {
  id: F.id,
  projectId: F.projectId,
  key: F.key,
  name: F.name,
  type: F.type,
  options: F.options,
  required: F.required,
  sortOrder: F.sortOrder,
};

export type CustomFieldDef = {
  id: number;
  projectId: number | null;
  key: string;
  name: string;
  type: CustomFieldType;
  options: { value: string; label: string; color?: string }[] | null;
  required: boolean;
  sortOrder: number;
};

/** All definitions (admin config view), with the project they are scoped to. */
export async function listAllCustomFields() {
  return db
    .select({ ...selectDef, projectKey: schema.projects.key, projectName: schema.projects.name })
    .from(F)
    .leftJoin(schema.projects, eq(schema.projects.id, F.projectId))
    .orderBy(sql`${F.projectId} nulls first`, asc(F.sortOrder), asc(F.id));
}

/** Global definitions plus the ones scoped to this project. */
export async function customFieldsForProject(actor: Actor, projectId: number): Promise<CustomFieldDef[]> {
  await assertCanView(actor, projectId);
  return db
    .select(selectDef)
    .from(F)
    .where(or(isNull(F.projectId), eq(F.projectId, projectId)))
    .orderBy(sql`${F.projectId} nulls first`, asc(F.sortOrder), asc(F.id));
}

function assertAdmin(actor: Actor) {
  if (!isAdmin(actor)) throw forbidden("Only administrators can manage custom fields");
}

async function assertCustomFieldProjectWritable(projectId: number | null) {
  if (projectId == null) return;
  const [project] = await db
    .select({ status: schema.projects.status })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId));
  if (!project) throw notFound("Project");
  if (project.status === "archived") throw conflict("Archived projects are read-only");
}

export async function createCustomField(actor: Actor, input: z.infer<typeof customFieldInput>) {
  assertAdmin(actor);
  await assertCustomFieldProjectWritable(input.projectId ?? null);
  const key = input.key ?? slugKey(input.name);
  const [dupe] = await db
    .select({ id: F.id })
    .from(F)
    .where(
      input.projectId
        ? and(eq(F.key, key), or(isNull(F.projectId), eq(F.projectId, input.projectId)))
        : eq(F.key, key),
    );
  if (dupe) throw conflict(`A field with key "${key}" already exists`);
  const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${F.sortOrder}), 0)` }).from(F);
  await db.insert(F).values({
    ...input,
    key,
    projectId: input.projectId ?? null,
    options: ["select", "multi_select"].includes(input.type) ? (input.options ?? []) : null,
    sortOrder: Number(max) + 1,
  });
  return listAllCustomFields();
}

export async function updateCustomField(actor: Actor, id: number, input: z.infer<typeof updateCustomFieldInput>) {
  assertAdmin(actor);
  const [before] = await db.select().from(F).where(eq(F.id, id));
  if (!before) throw notFound("Custom field");
  await assertCustomFieldProjectWritable(before.projectId);
  const isChoice = before.type === "select" || before.type === "multi_select";
  if (isChoice && input.options !== undefined && (input.options === null || input.options.length === 0)) {
    throw new ApiError("validation_failed", "Add at least one option");
  }
  await db
    .update(F)
    .set({ ...input, options: isChoice ? input.options : undefined })
    .where(eq(F.id, id));
  return listAllCustomFields();
}

export async function reorderCustomFields(actor: Actor, ids: number[]) {
  assertAdmin(actor);
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) await tx.update(F).set({ sortOrder: i + 1 }).where(eq(F.id, id));
  });
  return listAllCustomFields();
}

export async function deleteCustomField(actor: Actor, id: number) {
  assertAdmin(actor);
  const [before] = await db.select({ projectId: F.projectId }).from(F).where(eq(F.id, id));
  if (!before) throw notFound("Custom field");
  await assertCustomFieldProjectWritable(before.projectId);
  const [row] = await db.delete(F).where(eq(F.id, id)).returning({ id: F.id });
  if (!row) throw notFound("Custom field");
  return listAllCustomFields();
}

function validate(def: CustomFieldDef, value: unknown): unknown {
  if (value === null || value === "" || (Array.isArray(value) && value.length === 0)) return null;
  const fail = (msg: string) => {
    throw new ApiError("validation_failed", `${def.name}: ${msg}`, [{ path: def.key, message: msg }]);
  };
  const values = new Set((def.options ?? []).map((o) => o.value));
  switch (def.type) {
    case "text":
      if (typeof value !== "string" || value.length > 2000) fail("Expected text up to 2000 characters");
      return (value as string).trim() || null;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) fail("Expected a number");
      return value;
    case "date":
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail("Expected YYYY-MM-DD");
      return value;
    case "select":
      if (typeof value !== "string" || !values.has(value)) fail("Unknown option");
      return value;
    case "multi_select":
      if (!Array.isArray(value) || value.some((v) => typeof v !== "string" || !values.has(v))) fail("Unknown option");
      return [...new Set(value as string[])];
    case "user":
      if (typeof value !== "number" || !Number.isInteger(value)) fail("Expected a user id");
      return value;
  }
}

async function display(def: CustomFieldDef, value: unknown): Promise<string | null> {
  if (value == null) return null;
  const label = (v: string) => def.options?.find((o) => o.value === v)?.label ?? v;
  if (def.type === "select") return label(value as string);
  if (def.type === "multi_select") return (value as string[]).map(label).join(", ");
  if (def.type === "user") {
    const [u] = await db.select({ name: schema.users.displayName }).from(schema.users).where(eq(schema.users.id, value as number));
    return u?.name ?? `#${value}`;
  }
  return String(value);
}

function isEmptyCustomValue(value: unknown) {
  return value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
}

/** Throws if any required custom field is missing from the given values map. */
export async function assertRequiredCustomFields(actor: Actor, projectId: number, values: Record<string, unknown> | null | undefined) {
  const defs = await customFieldsForProject(actor, projectId);
  const missing = defs.filter((d) => d.required && isEmptyCustomValue(values?.[d.key]));
  if (!missing.length) return;
  throw new ApiError(
    "validation_failed",
    `Required custom fields missing: ${missing.map((d) => d.name).join(", ")}`,
    missing.map((d) => ({ path: d.key, message: "Required" })),
  );
}

/** Merges values (keyed by field key) into the task's custom fields; `null` clears a value. Required fields cannot be cleared. */
export async function setTaskCustomFields(actor: Actor, taskRef: string | number, values: Record<string, unknown>) {
  const { id, projectId } = await taskIdFor(actor, taskRef, { edit: true });
  const defs = await customFieldsForProject(actor, projectId);
  const byKey = new Map(defs.map((d) => [d.key, d]));
  return db.transaction(async (tx) => {
    const [task] = await tx
      .select({ customFields: schema.tasks.customFields })
      .from(schema.tasks)
      .where(and(eq(schema.tasks.id, id), isNull(schema.tasks.deletedAt)))
      .for("update");
    if (!task) throw notFound("Task");
    const next = { ...(task.customFields ?? {}) };
    const changes: FieldChange[] = [];
    for (const [key, raw] of Object.entries(values)) {
      const def = byKey.get(key);
      if (!def) throw new ApiError("bad_request", `Unknown custom field "${key}"`);
      const value = validate(def, raw);
      if (def.required && isEmptyCustomValue(value)) {
        throw new ApiError("validation_failed", `${def.name} is required`, [{ path: def.key, message: "Required" }]);
      }
      if (def.type === "user" && value != null) {
        const [m] = await tx
          .select({ id: schema.projectMembers.userId })
          .from(schema.projectMembers)
          .where(and(eq(schema.projectMembers.projectId, projectId), inArray(schema.projectMembers.userId, [value as number])));
        if (!m) throw new ApiError("bad_request", "User must be a project member");
      }
      const prev = next[key] ?? null;
      if (JSON.stringify(prev) === JSON.stringify(value)) continue;
      if (value == null) delete next[key];
      else next[key] = value;
      changes.push({ field: def.name, from: await display(def, prev), to: await display(def, value) });
    }
    const missing = defs.filter((d) => d.required && isEmptyCustomValue(next[d.key]));
    if (missing.length) {
      throw new ApiError(
        "validation_failed",
        `Required custom fields missing: ${missing.map((d) => d.name).join(", ")}`,
        missing.map((d) => ({ path: d.key, message: "Required" })),
      );
    }
    if (changes.length) {
      await tx.update(schema.tasks).set({ customFields: next }).where(eq(schema.tasks.id, id));
      await logChange(tx, actor, { entityType: "task", entityId: id, projectId, action: "updated", changes });
    }
    return next;
  });
}
