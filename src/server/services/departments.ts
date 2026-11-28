import "server-only";
import { and, asc, count, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { DISCIPLINE_CODE_RE } from "@/lib/doc-engineering";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";
import { logChange } from "./common";
import { assertValidDisciplineCode } from "./disciplines";

export type DepartmentDTO = Awaited<ReturnType<typeof listDepartments>>[number];

export async function listDepartments() {
  const memberCounts = db
    .select({ departmentId: schema.users.departmentId, memberN: count().as("member_n") })
    .from(schema.users)
    .where(eq(schema.users.isActive, true))
    .groupBy(schema.users.departmentId)
    .as("mc");
  const docCounts = db
    .select({ departmentId: schema.docs.departmentId, docN: count().as("doc_n") })
    .from(schema.docs)
    .where(and(eq(schema.docs.scope, "department"), isNull(schema.docs.deletedAt)))
    .groupBy(schema.docs.departmentId)
    .as("dc");

  const rows = await db
    .select({
      id: schema.departments.id,
      name: schema.departments.name,
      code: schema.departments.code,
      hasDocSpace: schema.departments.hasDocSpace,
      description: schema.departments.description,
      parentId: schema.departments.parentId,
      leaderId: schema.departments.leaderId,
      leaderName: schema.users.displayName,
      leaderIsActive: schema.users.isActive,
      sortOrder: schema.departments.sortOrder,
      memberCount: memberCounts.memberN,
      docCount: docCounts.docN,
    })
    .from(schema.departments)
    .leftJoin(schema.users, eq(schema.users.id, schema.departments.leaderId))
    .leftJoin(memberCounts, eq(memberCounts.departmentId, schema.departments.id))
    .leftJoin(docCounts, eq(docCounts.departmentId, schema.departments.id))
    .orderBy(asc(schema.departments.sortOrder), asc(schema.departments.id));

  return rows.map((r) => ({
    ...r,
    memberCount: Number(r.memberCount ?? 0),
    docCount: Number(r.docCount ?? 0),
  }));
}

export const departmentInput = z.object({
  name: z.string().trim().min(1).max(120),
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(DISCIPLINE_CODE_RE, "Invalid discipline code")
    .nullish(),
  hasDocSpace: z.boolean().optional(),
  description: z.string().trim().max(2000).nullish(),
  parentId: z.number().int().nullish(),
  leaderId: z.number().int().nullish(),
  sortOrder: z.number().int().optional(),
});

export const departmentReorderInput = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(500),
});

async function assertParentValid(id: number | null, parentId: number | null | undefined) {
  if (parentId == null) return;
  if (id != null && parentId === id) throw new ApiError("bad_request", "A department cannot be its own parent");
  const all = await db.select({ id: schema.departments.id, parentId: schema.departments.parentId }).from(schema.departments);
  const parentOf = new Map(all.map((d) => [d.id, d.parentId]));
  if (!parentOf.has(parentId)) throw notFound("Parent department");
  if (id == null) return;
  let cur: number | null | undefined = parentId;
  while (cur != null) {
    if (cur === id) throw new ApiError("bad_request", "This would create a cycle");
    cur = parentOf.get(cur);
  }
}

async function assertLeaderValid(leaderId: number | null | undefined, requireActive: boolean) {
  if (leaderId == null) return;
  const [u] = await db
    .select({ id: schema.users.id, isActive: schema.users.isActive })
    .from(schema.users)
    .where(eq(schema.users.id, leaderId))
    .limit(1);
  if (!u) throw notFound("Leader user");
  if (requireActive && !u.isActive) {
    throw new ApiError("bad_request", "Department leader must be an active user", { code: "inactive_leader" });
  }
}

export async function createDepartment(actor: Actor, input: z.infer<typeof departmentInput>) {
  if (!isAdmin(actor)) throw forbidden();
  await assertParentValid(null, input.parentId);
  await assertLeaderValid(input.leaderId, true);
  if (input.code) await assertValidDisciplineCode(input.code, { requireActive: true });

  let sortOrder = input.sortOrder;
  if (sortOrder === undefined) {
    const [{ maxSort }] = await db
      .select({ maxSort: sql<number>`coalesce(max(${schema.departments.sortOrder}), 0)` })
      .from(schema.departments)
      .where(input.parentId == null ? isNull(schema.departments.parentId) : eq(schema.departments.parentId, input.parentId));
    sortOrder = Number(maxSort) + 10;
  }

  const hasDocSpace = input.hasDocSpace ?? Boolean(input.code);
  const [row] = await db
    .insert(schema.departments)
    .values({
      name: input.name,
      code: input.code ?? null,
      hasDocSpace,
      description: input.description ?? null,
      parentId: input.parentId ?? null,
      leaderId: input.leaderId ?? null,
      sortOrder,
    })
    .returning();

  await logChange(db, actor, { entityType: "department", entityId: row.id, action: "created" });
  return row;
}

export async function updateDepartment(actor: Actor, id: number, input: Partial<z.infer<typeof departmentInput>>) {
  if (!isAdmin(actor)) throw forbidden();
  const [before] = await db.select().from(schema.departments).where(eq(schema.departments.id, id));
  if (!before) throw notFound("Department");

  if (input.parentId !== undefined) await assertParentValid(id, input.parentId);
  if (input.leaderId !== undefined && input.leaderId !== before.leaderId) {
    await assertLeaderValid(input.leaderId, true);
  }
  if (input.code !== undefined && input.code !== null && input.code !== before.code) {
    await assertValidDisciplineCode(input.code, { requireActive: true });
  }

  const patch: Partial<typeof schema.departments.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.code !== undefined) patch.code = input.code ?? null;
  if (input.hasDocSpace !== undefined) {
    patch.hasDocSpace = input.hasDocSpace;
  } else if (input.code && !before.code) {
    patch.hasDocSpace = true;
  }
  if (input.description !== undefined) patch.description = input.description ?? null;
  if (input.parentId !== undefined) patch.parentId = input.parentId ?? null;
  if (input.leaderId !== undefined) patch.leaderId = input.leaderId ?? null;
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;

  const [row] = await db.update(schema.departments).set(patch).where(eq(schema.departments.id, id)).returning();
  await logChange(db, actor, { entityType: "department", entityId: id, action: "updated" });
  return row;
}

export async function reorderDepartments(actor: Actor, ids: number[]) {
  if (!isAdmin(actor)) throw forbidden();
  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      await tx.update(schema.departments).set({ sortOrder: (i + 1) * 10 }).where(eq(schema.departments.id, ids[i]));
    }
  });
  return { ok: true };
}

export async function deleteDepartment(actor: Actor, id: number) {
  if (!isAdmin(actor)) throw forbidden();
  const [child] = await db
    .select({ id: schema.departments.id })
    .from(schema.departments)
    .where(eq(schema.departments.parentId, id))
    .limit(1);
  if (child) {
    throw new ApiError("conflict", "Remove or move sub-departments first", { code: "department_has_children" });
  }

  const [{ activeDocs }] = await db
    .select({ activeDocs: count() })
    .from(schema.docs)
    .where(and(eq(schema.docs.departmentId, id), isNull(schema.docs.deletedAt)));
  if (Number(activeDocs) > 0) {
    throw new ApiError(
      "conflict",
      `Cannot delete department with ${activeDocs} document(s). Delete or move them first.`,
      { code: "department_has_docs", count: Number(activeDocs) },
    );
  }

  const [{ trashedDocs }] = await db
    .select({ trashedDocs: count() })
    .from(schema.docs)
    .where(and(eq(schema.docs.departmentId, id), isNotNull(schema.docs.deletedAt)));
  if (Number(trashedDocs) > 0) {
    throw new ApiError(
      "conflict",
      `Cannot delete department with ${trashedDocs} trashed document(s). Purge them first.`,
      { code: "department_has_trashed_docs", count: Number(trashedDocs) },
    );
  }

  const [row] = await db.delete(schema.departments).where(eq(schema.departments.id, id)).returning();
  if (!row) throw notFound("Department");
  await logChange(db, actor, { entityType: "department", entityId: id, action: "deleted", meta: { name: row.name } });
}

export async function initEngineeringDisciplines(actor: Actor) {
  if (!isAdmin(actor)) throw forbidden();
  const [activeDisciplines, existing] = await Promise.all([
    db
      .select()
      .from(schema.disciplines)
      .where(and(eq(schema.disciplines.isActive, true), ne(schema.disciplines.code, "general")))
      .orderBy(asc(schema.disciplines.sortOrder), asc(schema.disciplines.id)),
    db.select({ code: schema.departments.code, name: schema.departments.name }).from(schema.departments),
  ]);
  const existingCodes = new Set(existing.map((d) => d.code).filter(Boolean));
  const existingNames = new Set(existing.map((d) => d.name.trim()));
  let created = 0;
  let skipped = 0;
  for (const disc of activeDisciplines) {
    const spaceName = disc.nameEn?.trim() ? `${disc.name} ${disc.nameEn.trim()}` : disc.name;
    if (existingCodes.has(disc.code) || existingNames.has(spaceName) || existingNames.has(disc.name.trim())) {
      skipped++;
      continue;
    }
    const [row] = await db
      .insert(schema.departments)
      .values({
        name: spaceName,
        code: disc.code,
        hasDocSpace: true,
        description: disc.description,
        sortOrder: disc.sortOrder,
      })
      .returning();
    await logChange(db, actor, { entityType: "department", entityId: row.id, action: "created" });
    created++;
  }
  return { created, skipped };
}
