import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { addDependency, dependencyInput, listDependencies } from "@/server/services/task-relations";

type P = { task: string };

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await listDependencies(actor, task));
});

export const POST = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  return created(await addDependency(actor, task, await parseBody(req, dependencyInput)));
});
