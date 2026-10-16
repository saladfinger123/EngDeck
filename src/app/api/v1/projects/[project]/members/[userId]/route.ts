import { requireActor } from "@/server/auth";
import { intParam, noContent, route } from "@/server/http";
import { getProject, removeMember } from "@/server/services/projects";

export const DELETE = route<{ project: string; userId: string }>(async (_req, { project, userId }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  await removeMember(actor, id, intParam(userId, "userId"));
  return noContent();
});
