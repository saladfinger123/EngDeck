import { requireActor } from "@/server/auth";
import { created, ok, parseBody, parseQuery, route } from "@/server/http";
import {
  createExternalParty,
  createExternalPartyInput,
  listExternalParties,
  listExternalPartiesQuery,
} from "@/server/services/external-parties";

export const GET = route(async (req) => {
  const actor = await requireActor();
  const query = parseQuery(req, listExternalPartiesQuery);
  return ok(await listExternalParties(actor, query));
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await createExternalParty(actor, await parseBody(req, createExternalPartyInput)));
});
