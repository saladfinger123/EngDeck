import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { createWebhook, listWebhooks, webhookInput } from "@/server/services/webhooks";

export const GET = route(async () => {
  const actor = await requireActor();
  return ok(await listWebhooks(actor));
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await createWebhook(actor, await parseBody(req, webhookInput)));
});
