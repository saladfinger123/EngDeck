import { requireActor } from "@/server/auth";
import { created, ok, parseBody, parseQuery, route } from "@/server/http";
import {
  createTaskTemplate,
  createTaskTemplateInput,
  listTaskTemplates,
  listTaskTemplatesQuery,
} from "@/server/services/task-templates";

export const GET = route(async (req) => {
  const actor = await requireActor();
  return ok(await listTaskTemplates(actor, parseQuery(req, listTaskTemplatesQuery)));
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await createTaskTemplate(actor, await parseBody(req, createTaskTemplateInput)));
});
