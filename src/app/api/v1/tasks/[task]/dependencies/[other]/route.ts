import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { removeDependency } from "@/server/services/task-relations";

type P = { task: string; other: string };

export const DELETE = route<P>(async (_req, { task, other }) => {
  const actor = await requireActor();
  return ok(await removeDependency(actor, task, other));
});
