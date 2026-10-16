import { requireActor } from "@/server/auth";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import { respondHandoff, respondHandoffInput, withdrawHandoff } from "@/server/services/handoffs";

type P = { id: string };

/** Accept or decline: `{ "status": "accepted" | "rejected" }`. */
export const PATCH = route<P>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await respondHandoff(actor, intParam(id), await parseBody(req, respondHandoffInput)));
});

export const DELETE = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  await withdrawHandoff(actor, intParam(id));
  return noContent();
});
