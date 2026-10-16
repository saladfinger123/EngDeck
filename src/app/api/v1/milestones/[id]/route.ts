import { requireActor } from "@/server/auth";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import { deleteMilestone, getMilestone, updateMilestone, updateMilestoneInput } from "@/server/services/milestones";

type P = { id: string };

export const GET = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await getMilestone(actor, intParam(id)));
});

export const PATCH = route<P>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateMilestone(actor, intParam(id), await parseBody(req, updateMilestoneInput)));
});

export const DELETE = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteMilestone(actor, intParam(id));
  return noContent();
});
