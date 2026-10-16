import { requireActor } from "@/server/auth";
import { intParam, ok, route } from "@/server/http";
import { testWebhook } from "@/server/services/webhooks";

export const POST = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await testWebhook(actor, intParam(id)));
});
