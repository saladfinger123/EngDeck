import { requireActor } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { disciplineReorderInput, reorderDisciplines } from "@/server/services/disciplines";

export const POST = route(async (req) => {
  const actor = await requireActor();
  const { ids } = await parseBody(req, disciplineReorderInput);
  return ok(await reorderDisciplines(actor, ids));
});
