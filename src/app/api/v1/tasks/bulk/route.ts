import { requireActor } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { bulkUpdateTasks } from "@/server/services/tasks";
import { bulkUpdateTasksInput } from "@/server/task-excel-utils";

export const POST = route(async (req) => {
  const actor = await requireActor();
  const input = await parseBody(req, bulkUpdateTasksInput);
  return ok(await bulkUpdateTasks(actor, input));
});
