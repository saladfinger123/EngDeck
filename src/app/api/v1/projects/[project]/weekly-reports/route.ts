import { requireActor } from "@/server/auth";
import { ok, parseBody, parseQuery, route } from "@/server/http";
import { getProject } from "@/server/services/projects";
import { listWeeklyReports, upsertMyWeeklyReport, upsertWeeklyReportInput, weekQuery } from "@/server/services/weekly-reports";

type P = { project: string };

export const GET = route<P>(async (req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await listWeeklyReports(actor, id, parseQuery(req, weekQuery).week));
});

/** Creates or replaces the caller's report for `weekStart`; empty content deletes it. */
export const PUT = route<P>(async (req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return ok(await upsertMyWeeklyReport(actor, id, await parseBody(req, upsertWeeklyReportInput)));
});
