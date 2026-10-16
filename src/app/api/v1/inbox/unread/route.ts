import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { unreadCounts } from "@/server/services/notifications";

export const GET = route(async () => {
  const actor = await requireActor();
  return ok(await unreadCounts(actor));
});
