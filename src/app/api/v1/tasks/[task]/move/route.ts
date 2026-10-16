import { requireActor } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { moveTask, moveTaskInput } from "@/server/services/project-views";

type P = { task: string };

export const POST = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  return ok(await moveTask(actor, task, await parseBody(req, moveTaskInput)));
});
