import { requireActor } from "@/server/auth";
import { intParam, ok, route } from "@/server/http";
import { restoreDoc } from "@/server/services/docs";

type P = { id: string };

export const POST = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await restoreDoc(actor, intParam(id)));
});
