import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { getDashboard } from "@/server/services/dashboard";

export const GET = route(async () => {
  const actor = await requireActor();
  return ok(await getDashboard(actor));
});
