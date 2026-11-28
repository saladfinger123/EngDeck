import "server-only";
import { revalidateTag } from "next/cache";
import { asc, count, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { DISCIPLINE_CODE_RE } from "@/lib/doc-engineering";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";
import { logChange } from "./common";

function invalidateDisciplinesMeta() {
  try {
    revalidateTag("task-meta", { expire: 0 });
  } catch {
    // Ignore outside Next.js cache context (e.g. CLI scripts/tests).
  }
}

export function slugDisciplineCode(name: string) {
  const s = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^[^a-z]+/, "")
    .slice(0, 24);
  return s || `disc_${Date.now().toString(36)}`;
}

async function uniqueDisciplineCode(base: string) {
  const rows = await db.select({ code: schema.disciplines.code }).from(schema.disciplines);
  const used = new Set(rows.map((r) => r.code));
  let c = base;
  for (let i = 2; used.has(c); i++) c = `${base.slice(0, 28)}_${i}`;
  return c;
}

const codeField = z
  .string()
  .trim()
  .toLowerCase()
  .regex(DISCIPLINE_CODE_RE, "Lowercase letters, digits and underscores, starting with a letter");

export const disciplineCreateInput = z.object({
  code: codeField.optional(),
  name: z.string().trim().min(1).max(80),
  nameEn: z.string().trim().max(80).nullish(),
  description: z.string().trim().max(2000).nullish(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});

export const disciplineUpdateInput = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  nameEn: z.string().trim().max(80).nullish(),
  description: z.string().trim().max(2000).nullish(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});

export const disciplineReorderInput = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(200),
});

export async function listDisciplines(opts?: { includeInactive?: boolean }) {
  const deptCounts = db
    .select({ code: schema.departments.code, deptN: count().as("dept_n") })
    .from(schema.departments)
    .groupBy(schema.departments.code)
    .as("dc");
  const docCounts = db
    .select({ discipline: schema.docs.discipline, docN: count().as("doc_n") })
    .from(schema.docs)
    .where(isNull(schema.docs.deletedAt))
    .groupBy(schema.docs.discipline)
    .as("docc");

  const D = schema.disciplines;
  const rows = await db
    .select({
      id: D.id,
      code: D.code,
      name: D.name,
      nameEn: D.nameEn,
      description: D.description,
      sortOrder: D.sortOrder,
      isSystem: D.isSystem,
      isActive: D.isActive,
      departmentCount: deptCounts.deptN,
      docCount: docCounts.docN,
    })
    .from(D)
    .leftJoin(deptCounts, eq(deptCounts.code, D.code))
    .leftJoin(docCounts, eq(docCounts.discipline, D.code))
    .where(opts?.includeInactive ? undefined : eq(D.isActive, true))
    .orderBy(asc(D.sortOrder), asc(D.id));

  return rows.map((r) => ({
    ...r,
    departmentCount: Number(r.departmentCount ?? 0),
    docCount: Number(r.docCount ?? 0),
  }));
}

export type DisciplineDTO = Awaited<ReturnType<typeof listDisciplines>>[number];

export async function assertValidDisciplineCode(
  code: string | null | undefined,
  opts?: { requireActive?: boolean },
) {
  if (!code) return null;
  const [row] = await db
    .select({ id: schema.disciplines.id, code: schema.disciplines.code, isActive: schema.disciplines.isActive })
    .from(schema.disciplines)
    .where(eq(schema.disciplines.code, code))
    .limit(1);
  if (!row) {
    throw new ApiError("bad_request", `Unknown discipline code "${code}"`, { code: "unknown_discipline" });
  }
  if (opts?.requireActive && !row.isActive) {
    throw new ApiError("bad_request", `Discipline "${code}" is inactive`, { code: "inactive_discipline" });
  }
  return row;
}

export async function createDiscipline(actor: Actor, input: z.infer<typeof disciplineCreateInput>) {
  if (!isAdmin(actor)) throw forbidden();
  let code = input.code;
  if (code) {
    const [dup] = await db
      .select({ id: schema.disciplines.id })
      .from(schema.disciplines)
      .where(eq(schema.disciplines.code, code))
      .limit(1);
    if (dup) throw new ApiError("conflict", `Discipline code "${code}" already exists`, { code: "discipline_code_taken" });
  } else {
    code = await uniqueDisciplineCode(slugDisciplineCode(input.nameEn?.trim() || input.name));
  }

  let sortOrder = input.sortOrder;
  if (sortOrder === undefined) {
    const [{ maxSort }] = await db
      .select({ maxSort: sql<number>`coalesce(max(${schema.disciplines.sortOrder}), 0)` })
      .from(schema.disciplines);
    sortOrder = Number(maxSort) + 10;
  }

  const [row] = await db
    .insert(schema.disciplines)
    .values({
      code,
      name: input.name,
      nameEn: input.nameEn || null,
      description: input.description || null,
      sortOrder,
      isSystem: false,
      isActive: input.isActive ?? true,
    })
    .returning();

  await logChange(db, actor, { entityType: "department", entityId: row.id, action: "discipline_created", meta: { code: row.code } });
  invalidateDisciplinesMeta();
  return row;
}

export async function updateDiscipline(actor: Actor, id: number, input: z.infer<typeof disciplineUpdateInput>) {
  if (!isAdmin(actor)) throw forbidden();
  const [before] = await db.select().from(schema.disciplines).where(eq(schema.disciplines.id, id));
  if (!before) throw notFound("Discipline");

  const patch: Partial<typeof schema.disciplines.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.nameEn !== undefined) patch.nameEn = input.nameEn || null;
  if (input.description !== undefined) patch.description = input.description || null;
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
  if (input.isActive !== undefined) patch.isActive = input.isActive;

  const [row] = await db.update(schema.disciplines).set(patch).where(eq(schema.disciplines.id, id)).returning();
  await logChange(db, actor, { entityType: "department", entityId: id, action: "discipline_updated", meta: { code: row.code } });
  invalidateDisciplinesMeta();
  return row;
}

export async function reorderDisciplines(actor: Actor, ids: number[]) {
  if (!isAdmin(actor)) throw forbidden();
  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      await tx.update(schema.disciplines).set({ sortOrder: (i + 1) * 10 }).where(eq(schema.disciplines.id, ids[i]));
    }
  });
  invalidateDisciplinesMeta();
  return { ok: true };
}

export async function deleteDiscipline(actor: Actor, id: number) {
  if (!isAdmin(actor)) throw forbidden();
  const [row] = await db.select().from(schema.disciplines).where(eq(schema.disciplines.id, id));
  if (!row) throw notFound("Discipline");

  const [{ deptCount }] = await db
    .select({ deptCount: count() })
    .from(schema.departments)
    .where(eq(schema.departments.code, row.code));
  if (Number(deptCount) > 0) {
    throw new ApiError(
      "conflict",
      `Cannot delete discipline "${row.code}" because ${deptCount} department(s) still reference it. Deactivate it or unlink departments first.`,
      { code: "discipline_in_use_departments", count: Number(deptCount) },
    );
  }

  const [{ docCount }] = await db
    .select({ docCount: count() })
    .from(schema.docs)
    .where(eq(schema.docs.discipline, row.code));
  if (Number(docCount) > 0) {
    throw new ApiError(
      "conflict",
      `Cannot delete discipline "${row.code}" because ${docCount} document(s) reference it. Deactivate it instead.`,
      { code: "discipline_in_use_docs", count: Number(docCount) },
    );
  }

  await db.delete(schema.disciplines).where(eq(schema.disciplines.id, id));
  await logChange(db, actor, { entityType: "department", entityId: id, action: "discipline_deleted", meta: { code: row.code, name: row.name } });
  invalidateDisciplinesMeta();
}
