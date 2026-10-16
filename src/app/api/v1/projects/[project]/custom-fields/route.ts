import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { customFieldsForProject } from "@/server/services/custom-fields";
import { getProject } from "@/server/services/projects";

type P = { project: string };

export const GET = route<P>(async (_req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await customFieldsForProject(actor, id));
});
