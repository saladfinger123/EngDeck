import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { getProjectContext } from "@/server/services/docs";

export const GET = route<{ project: string }>(async (req, { project }) => {
  const actor = await requireActor();
  const includeDocBody = req.nextUrl.searchParams.get("includeDocBody") !== "false";
  return ok(await getProjectContext(actor, decodeURIComponent(project), { includeDocBody }));
});
