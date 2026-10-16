import { requireActor } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { labelsForTasks, setTaskLabels, setTaskLabelsInput } from "@/server/services/labels";
import { taskIdFor } from "@/server/services/tasks";

type P = { task: string };

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  const { id } = await taskIdFor(actor, task);
  return ok((await labelsForTasks([id])).get(id) ?? []);
});

export const PUT = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  const { labelIds } = await parseBody(req, setTaskLabelsInput);
  return ok(await setTaskLabels(actor, task, labelIds));
});
