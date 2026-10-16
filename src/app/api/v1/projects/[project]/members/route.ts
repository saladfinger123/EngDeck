import { requireActor } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { addMember, getProject, listMembers, memberInput } from "@/server/services/projects";

type P = { project: string };

export const GET = route<P>(async (_req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await listMembers(actor, id));
});

export const POST = route<P>(async (req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await addMember(actor, id, await parseBody(req, memberInput)));
});
