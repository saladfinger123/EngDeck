import { requireActor } from "@/server/auth";
import { created, ok, parseBody, parseQuery, route } from "@/server/http";
import { createDoc, createDocInput, listDocs, listDocsQuery } from "@/server/services/docs";

export const GET = route(async (req) => {
  const actor = await requireActor();
  return ok(await listDocs(actor, parseQuery(req, listDocsQuery)));
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await createDoc(actor, await parseBody(req, createDocInput)));
});
