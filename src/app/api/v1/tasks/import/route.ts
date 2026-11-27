import { getLocale } from "next-intl/server";
import { requireActor } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { ok, route } from "@/server/http";
import { buildTaskImportTemplate, importTasksWorkbook } from "@/server/services/task-excel";

export const GET = route(async (req) => {
  await requireActor();
  const locale = req.nextUrl.searchParams.get("locale") ?? (await getLocale());
  const body = await buildTaskImportTemplate(locale);
  const name = locale.startsWith("zh") ? "任务导入模板.xlsx" : "task-import-template.xlsx";
  return new Response(new Uint8Array(body), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="task-import-template.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
});

/** multipart/form-data: `file` (.xlsx), `project` (id or key), `dryRun` ("true" to only validate). */
export const POST = route(async (req) => {
  const actor = await requireActor();
  const form = await req.formData().catch(() => {
    throw new ApiError("bad_request", "Expected multipart/form-data");
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError("bad_request", "Missing `file` field");
  if (file.size > 10 * 1024 * 1024) throw new ApiError("bad_request", "The file is larger than 10 MB", { code: "too_large" });
  const project = form.get("project");
  if (typeof project !== "string" || !project.trim()) throw new ApiError("bad_request", "Missing `project` field");
  const dryRun = form.get("dryRun") !== "false";
  return ok(await importTasksWorkbook(actor, project.trim(), await file.arrayBuffer(), { dryRun }));
});
