import { requireActor } from "@/server/auth";
import { noContent, ok, parseBody, route } from "@/server/http";
import { deleteTask, getTask, updateTask, updateTaskInput } from "@/server/services/tasks";

type P = { task: string };

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await getTask(actor, task));
});

export const PATCH = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  return ok(await updateTask(actor, task, await parseBody(req, updateTaskInput)));
});

export const DELETE = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  await deleteTask(actor, task);
  return noContent();
});
