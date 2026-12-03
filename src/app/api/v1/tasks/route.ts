import { requireActor } from "@/server/auth";
import { created, ok, parseBody, parseQuery, route } from "@/server/http";
import { createTask, createTaskInput, listTasks, listTasksQuery } from "@/server/services/tasks";

export const GET = route(async (req) => {
  const actor = await requireActor();
  const { items, ...meta } = await listTasks(actor, parseQuery(req, listTasksQuery));
  return ok(items, { meta });
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  const result = await createTask(actor, await parseBody(req, createTaskInput));
  return result.deduplicated ? ok(result) : created(result);
});
