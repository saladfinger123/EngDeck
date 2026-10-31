import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { addTaskFollowUp, followUpInput, listTaskFollowUps } from "@/server/services/follow-ups";

type P = { task: string };

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await listTaskFollowUps(actor, task));
});

export const POST = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  return created(await addTaskFollowUp(actor, task, await parseBody(req, followUpInput)));
});
