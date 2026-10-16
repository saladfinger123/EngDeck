import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { createDepartment, departmentInput, listDepartments } from "@/server/services/departments";

export const GET = route(async () => {
  await requireActor();
  return ok(await listDepartments());
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await createDepartment(actor, await parseBody(req, departmentInput)));
});
