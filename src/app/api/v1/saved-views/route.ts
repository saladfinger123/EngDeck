import { requireActor } from "@/server/auth";
import { created, ok, parseBody, parseQuery, route } from "@/server/http";
import { createSavedView, createSavedViewInput, listSavedViews, listSavedViewsQuery } from "@/server/services/saved-views";

export const GET = route(async (req) => {
  const actor = await requireActor();
  const query = parseQuery(req, listSavedViewsQuery);
  return ok(await listSavedViews(actor, query));
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await createSavedView(actor, await parseBody(req, createSavedViewInput)));
});
