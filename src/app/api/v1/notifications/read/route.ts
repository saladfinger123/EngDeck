import { requireActor } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { markNotificationsRead, markReadInput, unreadCounts } from "@/server/services/notifications";

/** `{ "ids": [1, 2] }` or `{ "all": true }`. Returns the new unread counts. */
export const POST = route(async (req) => {
  const actor = await requireActor();
  await markNotificationsRead(actor, await parseBody(req, markReadInput));
  return ok(await unreadCounts(actor));
});
