import { requireActor } from "@/server/auth";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import { deleteDiscipline, disciplineUpdateInput, updateDiscipline } from "@/server/services/disciplines";

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateDiscipline(actor, intParam(id), await parseBody(req, disciplineUpdateInput)));
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteDiscipline(actor, intParam(id));
  return noContent();
});
