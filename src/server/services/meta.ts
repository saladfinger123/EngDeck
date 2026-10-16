import "server-only";
import { asc, desc, isNull } from "drizzle-orm";
import { db, schema } from "@/db";

export async function getTaskMeta() {
  const [statuses, types, priorities] = await Promise.all([
    db.select().from(schema.taskStatuses).where(isNull(schema.taskStatuses.projectId)).orderBy(asc(schema.taskStatuses.sortOrder)),
    db.select().from(schema.taskTypes).where(isNull(schema.taskTypes.projectId)).orderBy(asc(schema.taskTypes.sortOrder)),
    db.select().from(schema.taskPriorities).orderBy(desc(schema.taskPriorities.level)),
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
  };
}

export type TaskMeta = Awaited<ReturnType<typeof getTaskMeta>>;
