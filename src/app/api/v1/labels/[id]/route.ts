import { requireActor } from "@/server/auth";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import { deleteLabel, updateLabel, updateLabelInput } from "@/server/services/labels";

type P = { id: string };

export const PATCH = route<P>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateLabel(actor, intParam(id), await parseBody(req, updateLabelInput)));
});

export const DELETE = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteLabel(actor, intParam(id));
  return noContent();
});
