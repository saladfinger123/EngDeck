import { requireActor } from "@/server/auth";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import { deleteWorkLog, updateWorkLog, updateWorkLogInput } from "@/server/services/work-logs";

type P = { id: string };

export const PATCH = route<P>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateWorkLog(actor, intParam(id), await parseBody(req, updateWorkLogInput)));
});

export const DELETE = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteWorkLog(actor, intParam(id));
  return noContent();
});
