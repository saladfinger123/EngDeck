import { requireActor } from "@/server/auth";
import { ok, parseQuery, route } from "@/server/http";
import { activityFeed, feedQuery } from "@/server/services/activity";

export const GET = route(async (req) => {
  const actor = await requireActor();
  return ok(await activityFeed(actor, parseQuery(req, feedQuery)));
});
