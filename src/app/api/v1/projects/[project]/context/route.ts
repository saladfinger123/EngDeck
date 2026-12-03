import { z } from "zod";
import { requireActor } from "@/server/auth";
import { ok, route } from "@/server/http";
import { getProjectContext, PROJECT_CONTEXT_INCLUDES, type ProjectContextInclude } from "@/server/services/docs";

const maxCharsSchema = z.coerce.number().int().min(200).max(500_000);
const includeItemSchema = z.enum(PROJECT_CONTEXT_INCLUDES);

export const GET = route<{ project: string }>(async (req, { project }) => {
  const actor = await requireActor();
  const sp = req.nextUrl.searchParams;
  const includeDocBody = sp.get("includeDocBody") !== "false";

  const rawInclude = sp.get("include")?.trim();
  let include: ProjectContextInclude[] | "all" | undefined;
  if (rawInclude === "all") {
    include = "all";
  } else if (rawInclude) {
    include = rawInclude
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((item) => includeItemSchema.parse(item));
  }

  const rawMaxChars = sp.get("maxChars");
  const maxChars = rawMaxChars ? maxCharsSchema.parse(rawMaxChars) : undefined;

  return ok(await getProjectContext(actor, project, { includeDocBody, include, maxChars }));
});
