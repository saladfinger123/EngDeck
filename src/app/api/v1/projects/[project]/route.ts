import { requireActor } from "@/server/auth";
import { noContent, ok, parseBody, route } from "@/server/http";
import { deleteProject, getProject, updateProject, updateProjectInput } from "@/server/services/projects";

type P = { project: string };

export const GET = route<P>(async (_req, { project }) => {
  const actor = await requireActor();
  return ok(await getProject(actor, project));
});

export const PATCH = route<P>(async (req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await updateProject(actor, id, await parseBody(req, updateProjectInput)));
});

export const DELETE = route<P>(async (_req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  await deleteProject(actor, id);
  return noContent();
});
