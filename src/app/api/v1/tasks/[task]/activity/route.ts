import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { taskActivity } from "@/server/services/activity";

export const GET = route<{ task: string }>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await taskActivity(actor, task));
});
