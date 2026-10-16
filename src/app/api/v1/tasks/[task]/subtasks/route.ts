import { requireActor } from "@/server/auth";
import { created, ok, route } from "@/server/http";
import { listSubtasks } from "@/server/services/task-relations";
import { createTask, createTaskInput, taskIdFor } from "@/server/services/tasks";

type P = { task: string };

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await listSubtasks(actor, task));
});

export const POST = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  const parent = await taskIdFor(actor, task, { edit: true });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const input = createTaskInput.parse({ ...body, projectId: parent.projectId, parentId: parent.id });
  return created(await createTask(actor, input));
});
