import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { createTaskWorkLog, listTaskWorkLogs, workLogInput } from "@/server/services/work-logs";

type P = { task: string };

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  const { items, totalHours } = await listTaskWorkLogs(actor, task);
  return ok(items, { meta: { totalHours } });
});

export const POST = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  return created(await createTaskWorkLog(actor, task, await parseBody(req, workLogInput.omit({ taskId: true }))));
});
