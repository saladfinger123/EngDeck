import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { createMilestone, listMilestones, milestoneInput } from "@/server/services/milestones";
import { getProject } from "@/server/services/projects";

type P = { project: string };

export const GET = route<P>(async (_req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await listMilestones(actor, id));
});

export const POST = route<P>(async (req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return created(await createMilestone(actor, id, await parseBody(req, milestoneInput)));
});
