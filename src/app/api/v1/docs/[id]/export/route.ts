import { requireActor } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { intParam, route } from "@/server/http";
import { exportDocMarkdown } from "@/server/services/docs";

type P = { id: string };

export const GET = route<P>(async (req, { id }) => {
  const actor = await requireActor();
  const format = (req.nextUrl.searchParams.get("format") ?? "md").trim().toLowerCase();
  if (format !== "md" && format !== "markdown") {
    throw new ApiError("bad_request", `Unsupported export format "${format}". Supported formats: md`);
  }
  const rawChildren = req.nextUrl.searchParams.get("includeChildren");
  const includeChildren = rawChildren === "true" || rawChildren === "1";
  const result = await exportDocMarkdown(actor, intParam(id), { includeChildren });
  const asciiName = result.filename.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "") || `doc-${result.id}.md`;
  return new Response(result.markdown, {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
    },
  });
});
