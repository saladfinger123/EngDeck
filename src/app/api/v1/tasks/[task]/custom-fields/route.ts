import { requireActor } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { setCustomFieldsInput, setTaskCustomFields } from "@/server/services/custom-fields";

type P = { task: string };

export const PATCH = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  const { values } = await parseBody(req, setCustomFieldsInput);
  return ok(await setTaskCustomFields(actor, task, values));
});
