import "server-only";
import { revalidateTag } from "next/cache";
import { and, asc, count, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";

function invalidateTaskMeta() {
  try {
    revalidateTag("task-meta", { expire: 0 });
  } catch {
    // Ignore outside Next.js cache context (e.g. CLI scripts/tests).
  }
}

/** Admin configuration of global task statuses, types and priorities. */

export const CONFIG_KINDS = ["statuses", "types", "priorities"] as const;
export type ConfigKind = (typeof CONFIG_KINDS)[number];

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Expected a hex color");
const key = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_]{0,39}$/, "Lowercase letters, digits and underscores, starting with a letter");
const category = z.enum(["todo", "in_progress", "review", "done", "cancelled"]);

export const configInput = {
  statuses: z.object({ name: z.string().trim().min(1).max(80), key: key.optional(), color, category }),
  types: z.object({ name: z.string().trim().min(1).max(80), key: key.optional(), color }),
  priorities: z.object({ name: z.string().trim().min(1).max(80), key: key.optional(), color }),
};
export const configUpdate = {
  statuses: configInput.statuses.omit({ key: true }).partial(),
  types: configInput.types.omit({ key: true }).partial(),
  priorities: configInput.priorities.omit({ key: true }).partial(),
};
export const reorderInput = z.object({ ids: z.array(z.number().int().positive()).min(1).max(200) });

export function parseKind(kind: string): ConfigKind {
  if (!(CONFIG_KINDS as readonly string[]).includes(kind)) throw notFound("Configuration");
  return kind as ConfigKind;
}

function assertAdmin(actor: Actor) {
  if (!isAdmin(actor)) throw forbidden("Only administrators can change task configuration");
}

const tableFor = (kind: ConfigKind) =>
  kind === "statuses" ? schema.taskStatuses : kind === "types" ? schema.taskTypes : schema.taskPriorities;
const taskColumn = (kind: ConfigKind) =>
  kind === "statuses" ? schema.tasks.statusId : kind === "types" ? schema.tasks.typeId : schema.tasks.priorityId;

export function slugKey(name: string) {
  const s = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^[^a-z]+/, "")
    .slice(0, 32);
  return s || `custom_${Date.now().toString(36)}`;
}

async function uniqueKey(kind: ConfigKind, base: string) {
  const table = tableFor(kind);
  const rows = await db.select({ key: table.key }).from(table);
  const used = new Set(rows.map((r) => r.key));
  let k = base;
  for (let i = 2; used.has(k); i++) k = `${base.slice(0, 36)}_${i}`;
  return k;
}

export async function listConfig(kind: ConfigKind) {
  const usage = db
    .select({ id: taskColumn(kind), n: count().as("n") })
    .from(schema.tasks)
    .where(isNull(schema.tasks.deletedAt))
    .groupBy(taskColumn(kind))
    .as("u");
  if (kind === "statuses") {
    const S = schema.taskStatuses;
    const rows = await db
      .select({ item: S, usage: usage.n })
      .from(S)
      .leftJoin(usage, eq(usage.id, S.id))
      .where(isNull(S.projectId))
      .orderBy(asc(S.sortOrder), asc(S.id));
    return rows.map((r) => ({ ...r.item, usage: Number(r.usage ?? 0) }));
  }
  if (kind === "types") {
    const TT = schema.taskTypes;
    const rows = await db
      .select({ item: TT, usage: usage.n })
      .from(TT)
      .leftJoin(usage, eq(usage.id, TT.id))
      .where(isNull(TT.projectId))
      .orderBy(asc(TT.sortOrder), asc(TT.id));
    return rows.map((r) => ({ ...r.item, usage: Number(r.usage ?? 0) }));
  }
  const P = schema.taskPriorities;
  const rows = await db.select({ item: P, usage: usage.n }).from(P).leftJoin(usage, eq(usage.id, P.id)).orderBy(desc(P.level), asc(P.id));
  return rows.map((r) => ({ ...r.item, usage: Number(r.usage ?? 0) }));
}

export type ConfigItem = Awaited<ReturnType<typeof listConfig>>[number];

export async function createConfig(actor: Actor, kind: ConfigKind, raw: unknown) {
  assertAdmin(actor);
  const input = configInput[kind].parse(raw);
  const k = await uniqueKey(kind, input.key ?? slugKey(input.name));
  if (kind === "statuses") {
    const S = schema.taskStatuses;
    const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${S.sortOrder}), 0)` }).from(S);
    const v = input as z.infer<typeof configInput.statuses>;
    await db.insert(S).values({ name: v.name, color: v.color, category: v.category, key: k, sortOrder: Number(max) + 1 });
  } else if (kind === "types") {
    const TT = schema.taskTypes;
    const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${TT.sortOrder}), 0)` }).from(TT);
    await db.insert(TT).values({ name: input.name, color: input.color, key: k, sortOrder: Number(max) + 1 });
  } else {
    const P = schema.taskPriorities;
    const [{ min }] = await db.select({ min: sql<number>`coalesce(min(${P.level}), 1)` }).from(P);
    await db.update(P).set({ level: sql`${P.level} + 1` });
    await db.insert(P).values({ name: input.name, color: input.color, key: k, level: Number(min) });
  }
  invalidateTaskMeta();
  return listConfig(kind);
}

function globalScopeFilter(kind: ConfigKind) {
  if (kind === "statuses") return isNull(schema.taskStatuses.projectId);
  if (kind === "types") return isNull(schema.taskTypes.projectId);
  return undefined;
}

export async function updateConfig(actor: Actor, kind: ConfigKind, id: number, raw: unknown) {
  assertAdmin(actor);
  const input = configUpdate[kind].parse(raw);
  const table = tableFor(kind);
  const scopeWhere = globalScopeFilter(kind);
  const [before] = await db
    .select({ id: table.id, isSystem: table.isSystem })
    .from(table)
    .where(scopeWhere ? and(eq(table.id, id), scopeWhere) : eq(table.id, id));
  if (!before) throw notFound("Item");
  if (kind === "statuses") {
    const v = input as z.infer<typeof configUpdate.statuses>;
    if (v.category && v.category !== "todo") await assertKeepsTodo(id);
    await db.update(schema.taskStatuses).set(v).where(and(eq(schema.taskStatuses.id, id), isNull(schema.taskStatuses.projectId)));
  } else if (kind === "types") {
    await db.update(schema.taskTypes).set(input).where(and(eq(schema.taskTypes.id, id), isNull(schema.taskTypes.projectId)));
  } else {
    await db.update(schema.taskPriorities).set(input).where(eq(schema.taskPriorities.id, id));
  }
  invalidateTaskMeta();
  return listConfig(kind);
}

async function assertKeepsTodo(exceptId: number) {
  const S = schema.taskStatuses;
  const [{ n }] = await db
    .select({ n: count() })
    .from(S)
    .where(and(isNull(S.projectId), eq(S.category, "todo"), ne(S.id, exceptId)));
  if (!n) throw new ApiError("bad_request", "At least one status must be in the To do category");
}

export async function reorderConfig(actor: Actor, kind: ConfigKind, ids: number[]) {
  assertAdmin(actor);
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) {
      if (kind === "statuses") await tx.update(schema.taskStatuses).set({ sortOrder: i + 1 }).where(and(eq(schema.taskStatuses.id, id), isNull(schema.taskStatuses.projectId)));
      else if (kind === "types") await tx.update(schema.taskTypes).set({ sortOrder: i + 1 }).where(and(eq(schema.taskTypes.id, id), isNull(schema.taskTypes.projectId)));
      else await tx.update(schema.taskPriorities).set({ level: ids.length - i }).where(eq(schema.taskPriorities.id, id));
    }
  });
  invalidateTaskMeta();
  return listConfig(kind);
}

/** Deletes a custom item. Tasks using it move to `replaceWith` (required for statuses). */
export async function deleteConfig(actor: Actor, kind: ConfigKind, id: number, replaceWith?: number) {
  assertAdmin(actor);
  const table = tableFor(kind);
  const scopeWhere = globalScopeFilter(kind);
  const [item] = await db
    .select({ id: table.id, isSystem: table.isSystem })
    .from(table)
    .where(scopeWhere ? and(eq(table.id, id), scopeWhere) : eq(table.id, id));
  if (!item) throw notFound("Item");
  if (item.isSystem) throw new ApiError("bad_request", "Built-in items cannot be deleted");
  if (replaceWith === id) throw new ApiError("bad_request", "Choose a different replacement");
  if (replaceWith) {
    const [r] = await db
      .select({ id: table.id })
      .from(table)
      .where(scopeWhere ? and(eq(table.id, replaceWith), scopeWhere) : eq(table.id, replaceWith));
    if (!r) throw new ApiError("bad_request", "Unknown replacement");
  }
  const col = taskColumn(kind);
  const [{ used }] = await db.select({ used: count() }).from(schema.tasks).where(eq(col, id));
  if (kind === "statuses") {
    await assertKeepsTodo(id);
    if (used && !replaceWith) throw new ApiError("conflict", "This status is in use. Choose a status to move its tasks to.");
  }
  await db.transaction(async (tx) => {
    if (used && replaceWith) {
      if (kind === "statuses") {
        const [st] = await tx.select({ category: schema.taskStatuses.category }).from(schema.taskStatuses).where(eq(schema.taskStatuses.id, replaceWith));
        await tx
          .update(schema.tasks)
          .set({ statusId: replaceWith, completedAt: st.category === "done" ? sql`coalesce(${schema.tasks.completedAt}, now())` : null })
          .where(eq(schema.tasks.statusId, id));
      } else if (kind === "types") {
        await tx.update(schema.tasks).set({ typeId: replaceWith }).where(eq(schema.tasks.typeId, id));
      } else {
        await tx.update(schema.tasks).set({ priorityId: replaceWith }).where(eq(schema.tasks.priorityId, id));
      }
    }
    if (kind === "statuses") await tx.delete(schema.taskStatuses).where(eq(schema.taskStatuses.id, id));
    else if (kind === "types") await tx.delete(schema.taskTypes).where(eq(schema.taskTypes.id, id));
    else await tx.delete(schema.taskPriorities).where(eq(schema.taskPriorities.id, id));
  });
  invalidateTaskMeta();
  return listConfig(kind);
}
