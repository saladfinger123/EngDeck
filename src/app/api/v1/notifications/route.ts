import { requireActor } from "@/server/auth";
import { ok, parseQuery, route } from "@/server/http";
import { listNotifications, listNotificationsQuery } from "@/server/services/notifications";

export const GET = route(async (req) => {
  const actor = await requireActor();
  return ok(await listNotifications(actor, parseQuery(req, listNotificationsQuery)));
});
