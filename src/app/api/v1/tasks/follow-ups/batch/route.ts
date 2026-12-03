import { requireActor } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { batchAddFollowUps, batchFollowUpsInput } from "@/server/services/follow-ups";

export const POST = route(async (req) => {
  const actor = await requireActor();
  return ok(await batchAddFollowUps(actor, await parseBody(req, batchFollowUpsInput)));
});
