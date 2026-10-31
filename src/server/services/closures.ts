import "server-only";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { userSummaryColumns } from "./common";
import { taskIdFor } from "./tasks";

export async function listTaskClosures(actor: Actor, taskRef: string | number) {
  const { id } = await taskIdFor(actor, taskRef);
  const C = schema.taskClosures;
  const rows = await db.select({ closure: C, actor: userSummaryColumns })
    .from(C)
    .leftJoin(schema.users, eq(schema.users.id, C.actorId))
    .where(eq(C.taskId, id))
    .orderBy(desc(C.createdAt), desc(C.id));
  return rows.map(({ closure, actor: closingActor }) => ({
    id: closure.id,
    taskId: closure.taskId,
    category: closure.category,
    result: closure.result,
    evidence: closure.evidence,
    createdAt: closure.createdAt,
    actor: closingActor,
    viaAgent: closure.viaAgent,
  }));
}

export type TaskClosureDTO = Awaited<ReturnType<typeof listTaskClosures>>[number];
