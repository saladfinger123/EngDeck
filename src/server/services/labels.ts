import "server-only";
import { and, asc, count, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { isAdmin, type Actor } from "../auth";
import { ApiError, conflict, forbidden, notFound } from "../errors";
import { logChange } from "./common";
import { assertCanEditContent, assertCanView } from "./projects";
import { taskIdFor } from "./tasks";

const L = schema.labels;

export const labelInput = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Expected a hex color"),
});
export const updateLabelInput = labelInput.partial();
export const setTaskLabelsInput = z.object({ labelIds: z.array(z.number().int().positive()).max(50) });

export type LabelDTO = { id: number; projectId: number | null; name: string; color: string; usage?: number };

/** Project labels plus global labels (projectId = null). Pass `null` for global labels only. */
export async function listLabels(actor: Actor, projectId: number | null) {
  if (projectId) await assertCanView(actor, projectId);
  const rows = await db
    .select({ id: L.id, projectId: L.projectId, name: L.name, color: L.color, usage: count(schema.taskLabels.taskId) })
    .from(L)
    .leftJoin(schema.taskLabels, eq(schema.taskLabels.labelId, L.id))
    .where(projectId ? or(isNull(L.projectId), eq(L.projectId, projectId)) : isNull(L.projectId))
    .groupBy(L.id)
    .orderBy(sql`${L.projectId} nulls first`, asc(L.name));
  return rows.map((r) => ({ ...r, usage: Number(r.usage) }));
}

async function assertCanWrite(actor: Actor, projectId: number | null) {
  if (projectId) await assertCanEditContent(actor, projectId);
  else if (!isAdmin(actor)) throw forbidden("Only administrators can manage global labels");
}

async function assertUniqueName(projectId: number | null, name: string, exceptId?: number) {
  const [dupe] = await db
    .select({ id: L.id })
    .from(L)
    .where(and(projectId ? eq(L.projectId, projectId) : isNull(L.projectId), sql`lower(${L.name}) = lower(${name})`));
  if (dupe && dupe.id !== exceptId) throw conflict(`Label "${name}" already exists`);
}

export async function createLabel(actor: Actor, projectId: number | null, input: z.infer<typeof labelInput>) {
  await assertCanWrite(actor, projectId);
  await assertUniqueName(projectId, input.name);
  const [row] = await db.insert(L).values({ ...input, projectId }).returning();
  return { id: row.id, projectId: row.projectId, name: row.name, color: row.color, usage: 0 };
}

async function load(id: number) {
  const [row] = await db.select().from(L).where(eq(L.id, id));
  if (!row) throw notFound("Label");
  return row;
}

export async function updateLabel(actor: Actor, id: number, input: z.infer<typeof updateLabelInput>) {
  const before = await load(id);
  await assertCanWrite(actor, before.projectId);
  if (input.name) await assertUniqueName(before.projectId, input.name, id);
  const [row] = await db.update(L).set(input).where(eq(L.id, id)).returning();
  return { id: row.id, projectId: row.projectId, name: row.name, color: row.color };
}

export async function deleteLabel(actor: Actor, id: number) {
  const before = await load(id);
  await assertCanWrite(actor, before.projectId);
  await db.delete(L).where(eq(L.id, id));
}

export async function labelsForTasks(taskIds: number[]) {
  const out = new Map<number, LabelDTO[]>();
  if (!taskIds.length) return out;
  const rows = await db
    .select({ taskId: schema.taskLabels.taskId, id: L.id, projectId: L.projectId, name: L.name, color: L.color })
    .from(schema.taskLabels)
    .innerJoin(L, eq(L.id, schema.taskLabels.labelId))
    .where(inArray(schema.taskLabels.taskId, taskIds))
    .orderBy(asc(L.name));
  for (const { taskId, ...label } of rows) out.set(taskId, [...(out.get(taskId) ?? []), label]);
  return out;
}

export async function setTaskLabels(actor: Actor, taskRef: string | number, labelIds: number[]) {
  const { id, projectId } = await taskIdFor(actor, taskRef, { edit: true });
  const ids = [...new Set(labelIds)];
  const allowed = ids.length
    ? await db
        .select({ id: L.id, name: L.name })
        .from(L)
        .where(and(inArray(L.id, ids), or(isNull(L.projectId), eq(L.projectId, projectId))))
    : [];
  if (allowed.length !== ids.length) throw new ApiError("bad_request", "Labels must belong to the task's project or be global");
  const before = (await labelsForTasks([id])).get(id) ?? [];
  const beforeIds = new Set(before.map((l) => l.id));
  const same = beforeIds.size === ids.length && ids.every((x) => beforeIds.has(x));
  if (!same) {
    await db.transaction(async (tx) => {
      await tx.delete(schema.taskLabels).where(eq(schema.taskLabels.taskId, id));
      if (ids.length) await tx.insert(schema.taskLabels).values(ids.map((labelId) => ({ taskId: id, labelId })));
      await tx.update(schema.tasks).set({ updatedAt: new Date() }).where(eq(schema.tasks.id, id));
      await logChange(tx, actor, {
        entityType: "task",
        entityId: id,
        projectId,
        action: "updated",
        changes: [
          {
            field: "labels",
            from: before.map((l) => l.name).join(", ") || null,
            to: allowed.map((l) => l.name).join(", ") || null,
          },
        ],
      });
    });
  }
  return (await labelsForTasks([id])).get(id) ?? [];
}
