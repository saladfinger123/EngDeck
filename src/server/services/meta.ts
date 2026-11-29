import "server-only";
import { unstable_cache } from "next/cache";
import { asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const loadTaskMeta = unstable_cache(
  async () => {
    const [statuses, types, priorities, disciplines] = await Promise.all([
      db.select().from(schema.taskStatuses).where(isNull(schema.taskStatuses.projectId)).orderBy(asc(schema.taskStatuses.sortOrder)),
      db.select().from(schema.taskTypes).where(isNull(schema.taskTypes.projectId)).orderBy(asc(schema.taskTypes.sortOrder)),
      db.select().from(schema.taskPriorities).orderBy(desc(schema.taskPriorities.level)),
      db.select().from(schema.disciplines).orderBy(asc(schema.disciplines.sortOrder), asc(schema.disciplines.id)),
    ]);
    const pick = <T extends { id: number; key: string; name: string; color: string; isSystem: boolean }>(r: T) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      color: r.color,
      isSystem: r.isSystem,
    });
    return {
      statuses: statuses.map((s) => ({ ...pick(s), category: s.category })),
      types: types.map(pick),
      priorities: priorities.map((p) => ({ ...pick(p), level: p.level })),
      disciplines: disciplines.map((d) => ({
        id: d.id,
        code: d.code,
        name: d.name,
        nameEn: d.nameEn,
        description: d.description,
        sortOrder: d.sortOrder,
        isSystem: d.isSystem,
        isActive: d.isActive,
      })),
    };
  },
  ["task-meta"],
  { tags: ["task-meta"], revalidate: 300 },
);

export async function getTaskMeta() {
  return loadTaskMeta();
}

export type TaskMeta = Awaited<ReturnType<typeof getTaskMeta>>;

const pickMetaItem = <T extends { id: number; key: string; name: string; color: string; isSystem: boolean }>(r: T) => ({
  id: r.id,
  key: r.key,
  name: r.name,
  color: r.color,
  isSystem: r.isSystem,
});

export async function getTaskMetaForProject(projectId: number): Promise<TaskMeta> {
  const base = await getTaskMeta();
  const [statuses, types] = await Promise.all([
    db
      .select()
      .from(schema.taskStatuses)
      .where(or(isNull(schema.taskStatuses.projectId), eq(schema.taskStatuses.projectId, projectId)))
      .orderBy(sql`${schema.taskStatuses.projectId} is null asc`, asc(schema.taskStatuses.sortOrder)),
    db
      .select()
      .from(schema.taskTypes)
      .where(or(isNull(schema.taskTypes.projectId), eq(schema.taskTypes.projectId, projectId)))
      .orderBy(sql`${schema.taskTypes.projectId} is null asc`, asc(schema.taskTypes.sortOrder)),
  ]);
  return {
    ...base,
    statuses: statuses.map((s) => ({ ...pickMetaItem(s), category: s.category })),
    types: types.map(pickMetaItem),
  };
}

export async function getVisibleTaskMeta(visibleIds: number[] | null): Promise<TaskMeta> {
  const base = await getTaskMeta();
  if (visibleIds !== null && visibleIds.length === 0) return base;
  const statusScope =
    visibleIds === null ? undefined : or(isNull(schema.taskStatuses.projectId), inArray(schema.taskStatuses.projectId, visibleIds));
  const typeScope =
    visibleIds === null ? undefined : or(isNull(schema.taskTypes.projectId), inArray(schema.taskTypes.projectId, visibleIds));
  const [statuses, types] = await Promise.all([
    db
      .select()
      .from(schema.taskStatuses)
      .where(statusScope)
      .orderBy(sql`${schema.taskStatuses.projectId} is not null asc`, asc(schema.taskStatuses.sortOrder)),
    db
      .select()
      .from(schema.taskTypes)
      .where(typeScope)
      .orderBy(sql`${schema.taskTypes.projectId} is not null asc`, asc(schema.taskTypes.sortOrder)),
  ]);
  return {
    ...base,
    statuses: statuses.map((s) => ({ ...pickMetaItem(s), category: s.category })),
    types: types.map(pickMetaItem),
  };
}
