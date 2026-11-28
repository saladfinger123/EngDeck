import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { initEngineeringDisciplines } from "@/server/services/departments";

export const POST = route(async () => {
  const actor = await requireActor();
  return ok(await initEngineeringDisciplines(actor));
});
