import { requireActor } from "@/server/auth";
import { ok, parseQuery, route } from "@/server/http";
import { getProject } from "@/server/services/projects";
import { projectTaskView, projectViewQuery } from "@/server/services/project-views";

type P = { project: string };

export const GET = route<P>(async (req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await projectTaskView(actor, id, parseQuery(req, projectViewQuery)));
});
