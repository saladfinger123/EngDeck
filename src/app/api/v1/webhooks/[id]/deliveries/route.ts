import { requireActor } from "@/server/auth";
import { intParam, ok, parseQuery, route } from "@/server/http";
import { deliveriesQuery, listDeliveries } from "@/server/services/webhooks";

export const GET = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await listDeliveries(actor, intParam(id), parseQuery(req, deliveriesQuery)));
});
