import { requireActor } from "@/server/auth";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import { deleteSavedView, getSavedView, updateSavedView, updateSavedViewInput } from "@/server/services/saved-views";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await getSavedView(actor, intParam(id)));
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateSavedView(actor, intParam(id), await parseBody(req, updateSavedViewInput)));
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteSavedView(actor, intParam(id));
  return noContent();
});
