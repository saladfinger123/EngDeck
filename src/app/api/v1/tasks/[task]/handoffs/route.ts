import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { createHandoff, createHandoffInput, listHandoffs } from "@/server/services/handoffs";

type P = { task: string };

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await listHandoffs(actor, task));
});

export const POST = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  return created(await createHandoff(actor, task, await parseBody(req, createHandoffInput)));
});
