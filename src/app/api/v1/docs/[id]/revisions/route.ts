import { requireActor } from "@/server/auth";
import { intParam, ok, route } from "@/server/http";
import { listDocRevisions } from "@/server/services/docs";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await listDocRevisions(actor, intParam(id)));
});
