import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { getTaskMeta } from "@/server/services/meta";

export const GET = route(async () => {
  await requireActor();
  return ok(await getTaskMeta());
});
