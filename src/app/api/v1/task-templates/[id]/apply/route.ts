import { requireActor } from "@/server/auth";
import { created, intParam, parseBody, route } from "@/server/http";
import { applyTaskTemplate, applyTaskTemplateInput } from "@/server/services/task-templates";

type P = { id: string };

export const POST = route<P>(async (req, { id }) => {
  const actor = await requireActor();
  return created(await applyTaskTemplate(actor, intParam(id), await parseBody(req, applyTaskTemplateInput)));
});
