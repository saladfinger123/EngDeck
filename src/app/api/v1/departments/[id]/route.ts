import { requireActor } from "@/server/auth";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import { deleteDepartment, departmentInput, updateDepartment } from "@/server/services/departments";

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateDepartment(actor, intParam(id), await parseBody(req, departmentInput.partial())));
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteDepartment(actor, intParam(id));
  return noContent();
});
