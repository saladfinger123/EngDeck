import { getLocale } from "next-intl/server";
import { requireActor } from "@/server/auth";
import { parseQuery, route } from "@/server/http";
import { exportTasksWorkbook } from "@/server/services/task-excel";
import { listTasksQuery } from "@/server/services/tasks";

export const GET = route(async (req) => {
  const actor = await requireActor();
  const query = parseQuery(req, listTasksQuery);
  const locale = req.nextUrl.searchParams.get("locale") ?? (await getLocale());
  const body = await exportTasksWorkbook(actor, query, locale);
  return new Response(new Uint8Array(body), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="engdeck-tasks.xlsx"',
    },
  });
});
