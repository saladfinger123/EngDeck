import { requireActor } from "@/server/auth";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import {
  deleteExternalParty,
  getExternalParty,
  updateExternalParty,
  updateExternalPartyInput,
} from "@/server/services/external-parties";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await getExternalParty(actor, intParam(id)));
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateExternalParty(actor, intParam(id), await parseBody(req, updateExternalPartyInput)));
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteExternalParty(actor, intParam(id));
  return noContent();
});
