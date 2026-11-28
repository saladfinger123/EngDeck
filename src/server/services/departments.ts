import "server-only";
import { asc, count, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { DOC_DISCIPLINES, ENGINEERING_DISCIPLINE_SPACES } from "@/lib/doc-engineering";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden, notFound } from "../errors";
import { logChange } from "./common";

export type DepartmentDTO = Awaited<ReturnType<typeof listDepartments>>[number];

export async function listDepartments() {
  const memberCounts = db
    .select({ departmentId: schema.users.departmentId, n: count().as("n") })
    .from(schema.users)
    .where(eq(schema.users.isActive, true))
    .groupBy(schema.users.departmentId)
    .as("mc");
  const rows = await db
    .select({
      id: schema.departments.id,
      name: schema.departments.name,
      code: schema.departments.code,
      description: schema.departments.description,
      parentId: schema.departments.parentId,
      leaderId: schema.departments.leaderId,
      leaderName: schema.users.displayName,
      sortOrder: schema.departments.sortOrder,
      memberCount: memberCounts.n,
    })
    .from(schema.departments)
    .leftJoin(schema.users, eq(schema.users.id, schema.departments.leaderId))
    .leftJoin(memberCounts, eq(memberCounts.departmentId, schema.departments.id))
    .orderBy(asc(schema.departments.sortOrder), asc(schema.departments.id));
  return rows.map((r) => ({ ...r, memberCount: Number(r.memberCount ?? 0) }));
}

export const departmentInput = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.enum(DOC_DISCIPLINES).nullish(),
  description: z.string().trim().max(2000).nullish(),
  parentId: z.number().int().nullish(),
  leaderId: z.number().int().nullish(),
  sortOrder: z.number().int().optional(),
});

async function assertNoCycle(id: number, parentId: number | null | undefined) {
  if (parentId == null) return;
  if (parentId === id) throw new ApiError("bad_request", "A department cannot be its own parent");
  const all = await db.select({ id: schema.departments.id, parentId: schema.departments.parentId }).from(schema.departments);
  const parentOf = new Map(all.map((d) => [d.id, d.parentId]));
  if (!parentOf.has(parentId)) throw notFound("Parent department");
  let cur: number | null | undefined = parentId;
  while (cur != null) {
    if (cur === id) throw new ApiError("bad_request", "This would create a cycle");
    cur = parentOf.get(cur);
  }
}

export async function createDepartment(actor: Actor, input: z.infer<typeof departmentInput>) {
  if (!isAdmin(actor)) throw forbidden();
  const [row] = await db.insert(schema.departments).values(input).returning();
  await logChange(db, actor, { entityType: "department", entityId: row.id, action: "created" });
  return row;
}

export async function updateDepartment(actor: Actor, id: number, input: Partial<z.infer<typeof departmentInput>>) {
  if (!isAdmin(actor)) throw forbidden();
  await assertNoCycle(id, input.parentId);
  const [row] = await db.update(schema.departments).set(input).where(eq(schema.departments.id, id)).returning();
  if (!row) throw notFound("Department");
  await logChange(db, actor, { entityType: "department", entityId: id, action: "updated" });
  return row;
}

export async function deleteDepartment(actor: Actor, id: number) {
  if (!isAdmin(actor)) throw forbidden();
  const [child] = await db.select({ id: schema.departments.id }).from(schema.departments).where(eq(schema.departments.parentId, id)).limit(1);
  if (child) throw new ApiError("conflict", "Remove or move sub-departments first");
  const [row] = await db.delete(schema.departments).where(eq(schema.departments.id, id)).returning();
  if (!row) throw notFound("Department");
  await logChange(db, actor, { entityType: "department", entityId: id, action: "deleted", meta: { name: row.name } });
}

export async function initEngineeringDisciplines(actor: Actor) {
  if (!isAdmin(actor)) throw forbidden();
  const existing = await db.select({ code: schema.departments.code, name: schema.departments.name }).from(schema.departments);
  const existingCodes = new Set(existing.map((d) => d.code).filter(Boolean));
  const existingNames = new Set(existing.map((d) => d.name.trim()));
  let created = 0;
  let skipped = 0;
  for (const space of ENGINEERING_DISCIPLINE_SPACES) {
    if (existingCodes.has(space.code) || existingNames.has(space.name)) {
      skipped++;
      continue;
    }
    const [row] = await db
      .insert(schema.departments)
      .values({ name: space.name, code: space.code, description: space.description, sortOrder: space.sortOrder })
      .returning();
    await logChange(db, actor, { entityType: "department", entityId: row.id, action: "created" });
    created++;
  }
  return { created, skipped };
}
