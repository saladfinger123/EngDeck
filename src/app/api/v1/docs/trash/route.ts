import { requireActor } from "@/server/auth";
import { ok, parseQuery, route } from "@/server/http";
import { listDeletedDocs, listDeletedDocsQuery } from "@/server/services/docs";

export const GET = route(async (req) => {
  const actor = await requireActor();
  return ok(await listDeletedDocs(actor, parseQuery(req, listDeletedDocsQuery)));
});
