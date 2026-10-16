import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { createLabel, labelInput, listLabels } from "@/server/services/labels";

export const GET = route(async () => {
  const actor = await requireActor();
  return ok(await listLabels(actor, null));
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await createLabel(actor, null, await parseBody(req, labelInput)));
});
