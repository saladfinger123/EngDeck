import { requireActor } from "@/server/auth";
import { intParam, ok, route } from "@/server/http";
import { listDocTasks } from "@/server/services/task-docs";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await listDocTasks(actor, intParam(id)));
});
