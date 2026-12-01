import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { listSubtasks } from "@/server/services/task-relations";
import { createSubtaskInput, createTask, createTaskInput, taskIdFor } from "@/server/services/tasks";

type P = { task: string };

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await listSubtasks(actor, task));
});

export const POST = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  const parent = await taskIdFor(actor, task, { edit: true });
  const body = await parseBody(req, createSubtaskInput);
  const input = createTaskInput.parse({ ...body, projectId: parent.projectId, parentId: parent.id });
  return created(await createTask(actor, input));
});
