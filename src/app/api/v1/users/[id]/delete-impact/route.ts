import { requireActor } from "@/server/auth";
import { intParam, ok, route } from "@/server/http";
import { getUserDeleteImpact } from "@/server/services/users";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await getUserDeleteImpact(actor, intParam(id)));
});
