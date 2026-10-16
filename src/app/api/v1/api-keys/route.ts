import { requireActor } from "@/server/auth";
import { created, ok, parseBody, parseQuery, route } from "@/server/http";
import { createApiKey, createApiKeyInput, listApiKeys, listApiKeysQuery } from "@/server/services/api-keys";

export const GET = route(async (req) => {
  const actor = await requireActor();
  const { all } = parseQuery(req, listApiKeysQuery);
  return ok(await listApiKeys(actor, { all: all === "true" }));
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await createApiKey(actor, await parseBody(req, createApiKeyInput)));
});
