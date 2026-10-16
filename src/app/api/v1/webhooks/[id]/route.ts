import { requireActor } from "@/server/auth";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import { deleteWebhook, getWebhook, updateWebhook, updateWebhookInput } from "@/server/services/webhooks";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await getWebhook(actor, intParam(id)));
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateWebhook(actor, intParam(id), await parseBody(req, updateWebhookInput)));
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteWebhook(actor, intParam(id));
  return noContent();
});
