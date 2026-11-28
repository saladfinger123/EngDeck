import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { initProjectDocSkeleton } from "@/server/services/docs";

export const POST = route<{ project: string }>(async (_req, { project }) => {
  const actor = await requireActor();
  return ok(await initProjectDocSkeleton(actor, decodeURIComponent(project)));
});
