import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { getProject, setArchived } from "@/server/services/projects";

export const POST = route<{ project: string }>(async (_req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await setArchived(actor, id, false));
});
