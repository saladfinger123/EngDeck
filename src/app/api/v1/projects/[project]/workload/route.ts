import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { getProject } from "@/server/services/projects";
import { memberWorkload } from "@/server/services/project-views";

type P = { project: string };

export const GET = route<P>(async (_req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await memberWorkload(actor, id));
});
