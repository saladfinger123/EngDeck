import { requireActor } from "@/server/auth";
import { created, ok, parseBody, parseQuery, route } from "@/server/http";
import { getProject } from "@/server/services/projects";
import { createProjectWorkLog, projectWorkLogs, projectWorkLogsQuery, workLogInput } from "@/server/services/work-logs";

type P = { project: string };

export const GET = route<P>(async (req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  const { items, summary } = await projectWorkLogs(actor, id, parseQuery(req, projectWorkLogsQuery));
  return ok(items, { meta: summary });
});

export const POST = route<P>(async (req, { project }) => {
  const actor = await requireActor();
  const { id } = await getProject(actor, project);
  return created(await createProjectWorkLog(actor, id, await parseBody(req, workLogInput)));
});
