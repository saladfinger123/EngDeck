import { z } from "zod";
import { requireActor } from "@/server/auth";
import { ok, parseQuery, route } from "@/server/http";
import { projectActivity } from "@/server/services/activity";
import { getProject } from "@/server/services/projects";

const query = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  before: z.coerce.number().int().optional(),
});

export const GET = route<{ project: string }>(async (req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await projectActivity(actor, id, parseQuery(req, query)));
});
