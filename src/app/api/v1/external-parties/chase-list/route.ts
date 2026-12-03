import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { buildExternalChaseList, chaseListQuery } from "@/server/services/external-parties";

export const GET = route(async (req) => {
  const actor = await requireActor();
  const sp = req.nextUrl.searchParams;
  const raw = {
    projectRef: sp.get("projectRef") ?? sp.get("project") ?? undefined,
    externalParty: sp.get("externalParty") ?? undefined,
    locale: sp.get("locale") ?? undefined,
    minWaitingDays: sp.get("minWaitingDays") ?? undefined,
  };
  return ok(await buildExternalChaseList(actor, chaseListQuery.parse(raw)));
});
