import { requireActor } from "@/server/auth";
import { created, ok, parseBody, parseQuery, route } from "@/server/http";
import { createProject, createProjectInput, listProjects, listProjectsQuery } from "@/server/services/projects";

export const GET = route(async (req) => {
  const actor = await requireActor();
  return ok(await listProjects(actor, parseQuery(req, listProjectsQuery)));
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await createProject(actor, await parseBody(req, createProjectInput)));
});
