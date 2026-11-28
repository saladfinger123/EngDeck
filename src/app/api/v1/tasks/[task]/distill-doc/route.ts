import { requireActor } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { distillTaskDocInput, distillTaskToDoc } from "@/server/services/docs";

export const POST = route<{ task: string }>(async (req, { task }) => {
  const actor = await requireActor();
  return ok(await distillTaskToDoc(actor, decodeURIComponent(task), await parseBody(req, distillTaskDocInput)));
});
