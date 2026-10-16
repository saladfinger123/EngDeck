import { requireActor } from "@/server/auth";
import { ok, parseQuery, route } from "@/server/http";
import { getProject } from "@/server/services/projects";
import { weekQuery, weeklyReportDraft } from "@/server/services/weekly-reports";

export const GET = route<{ project: string }>(async (req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await weeklyReportDraft(actor, id, parseQuery(req, weekQuery).week));
});
