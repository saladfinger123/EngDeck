import { requireActor } from "@/server/auth";
import { intParam, ok, route } from "@/server/http";
import { getDocRevision } from "@/server/services/docs";

export const GET = route<{ id: string; revisionId: string }>(async (_req, { id, revisionId }) => {
  const actor = await requireActor();
  return ok(await getDocRevision(actor, intParam(id), intParam(revisionId)));
});
