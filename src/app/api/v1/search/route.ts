import { requireActor } from "@/server/auth";
import { ok, parseQuery, route } from "@/server/http";
import { globalSearch, searchQuery } from "@/server/services/search";

export const GET = route(async (req) => {
  const actor = await requireActor();
  return ok(await globalSearch(actor, parseQuery(req, searchQuery)));
});
