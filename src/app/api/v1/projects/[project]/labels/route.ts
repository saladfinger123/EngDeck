import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { createLabel, labelInput, listLabels } from "@/server/services/labels";
import { getProject } from "@/server/services/projects";

type P = { project: string };

export const GET = route<P>(async (_req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await listLabels(actor, id));
});

export const POST = route<P>(async (req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return created(await createLabel(actor, id, await parseBody(req, labelInput)));
});
