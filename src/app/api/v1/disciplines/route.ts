import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { createDiscipline, disciplineCreateInput, listDisciplines } from "@/server/services/disciplines";

export const GET = route(async (req) => {
  await requireActor();
  const includeInactive = new URL(req.url).searchParams.get("includeInactive") === "true";
  return ok(await listDisciplines({ includeInactive }));
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await createDiscipline(actor, await parseBody(req, disciplineCreateInput)));
});
