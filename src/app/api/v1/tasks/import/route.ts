import { getLocale } from "next-intl/server";
import { requireActor } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { ok, readLimitedFormData, route } from "@/server/http";
import { buildTaskImportTemplate, importTasksWorkbook, MAX_IMPORT_BYTES } from "@/server/services/task-excel";

export const GET = route(async (req) => {
  const actor = await requireActor();
  const locale = req.nextUrl.searchParams.get("locale") ?? (await getLocale());
  const project = req.nextUrl.searchParams.get("project")?.trim() || undefined;
  const body = await buildTaskImportTemplate(locale, project, actor);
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
  const form = await readLimitedFormData(req, MAX_IMPORT_BYTES);
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError("bad_request", "Missing `file` field");
  if (file.size > MAX_IMPORT_BYTES) throw new ApiError("payload_too_large", "The file is larger than 10 MB", { code: "too_large" });
  const project = form.get("project");
  if (typeof project !== "string" || !project.trim()) throw new ApiError("bad_request", "Missing `project` field");
  const dryRun = form.get("dryRun") !== "false";
  return ok(await importTasksWorkbook(actor, project.trim(), await file.arrayBuffer(), { dryRun }));
});
