import { requireActor } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { departmentReorderInput, reorderDepartments } from "@/server/services/departments";

export const POST = route(async (req) => {
  const actor = await requireActor();
  const { ids } = await parseBody(req, departmentReorderInput);
  return ok(await reorderDepartments(actor, ids));
});
