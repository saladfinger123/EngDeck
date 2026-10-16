import { requireActor } from "@/server/auth";
import { intParam, ok, route } from "@/server/http";
import { redeliver } from "@/server/services/webhooks";

export const POST = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await redeliver(actor, intParam(id)));
});
