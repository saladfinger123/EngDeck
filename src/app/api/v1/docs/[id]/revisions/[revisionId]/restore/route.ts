import { requireActor } from "@/server/auth";
import { intParam, ok, route } from "@/server/http";
import { restoreDocRevision } from "@/server/services/docs";

export const POST = route<{ id: string; revisionId: string }>(async (_req, { id, revisionId }) => {
  const actor = await requireActor();
  return ok(await restoreDocRevision(actor, intParam(id), intParam(revisionId)));
});
