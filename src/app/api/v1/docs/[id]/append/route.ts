import { requireActor } from "@/server/auth";
import { intParam, ok, parseBody, route } from "@/server/http";
import { appendDoc, appendDocInput } from "@/server/services/docs";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await appendDoc(actor, intParam(id), await parseBody(req, appendDocInput)));
});
