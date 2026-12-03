import { getLocale } from "next-intl/server";
import { z } from "zod";
import { requireActor } from "@/server/auth";
import { ok, parseQuery, route } from "@/server/http";
import { exportProjectWeeklyRollupWorkbook, projectWeeklyRollup } from "@/server/services/weekly-reports";

type P = { project: string };

const rollupQuery = z.object({
  week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  format: z.enum(["json", "md", "xlsx"]).default("json"),
  locale: z.string().trim().max(16).optional(),
});

export const GET = route<P>(async (req, { project }) => {
  const actor = await requireActor();
  const query = parseQuery(req, rollupQuery);
  const rollup = await projectWeeklyRollup(actor, project, query.week);
  if (query.format === "md") {
    return new Response(rollup.markdown, {
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": `attachment; filename="${rollup.project.key}-rollup-${rollup.weekStart}.md"`,
      },
    });
  }
  if (query.format === "xlsx") {
    const locale = query.locale ?? (await getLocale());
    const body = await exportProjectWeeklyRollupWorkbook(rollup, locale);
    return new Response(new Uint8Array(body), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="${rollup.project.key}-rollup-${rollup.weekStart}.xlsx"`,
      },
    });
  }
  return ok(rollup);
});
