import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { listTaskClosures } from "@/server/services/closures";

type P = { task: string };

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await listTaskClosures(actor, task));
});
