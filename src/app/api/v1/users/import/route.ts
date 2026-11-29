import { requireAdmin } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { ok, readLimitedFormData, route } from "@/server/http";
import { MAX_IMPORT_BYTES } from "@/server/services/task-excel";
import { importOptions, importUsers } from "@/server/services/user-import";

/** multipart/form-data: `file` (.xlsx), `dryRun` ("true" to only validate), `defaultPassword`. */
export const POST = route(async (req) => {
  const actor = await requireAdmin();
  const form = await readLimitedFormData(req, MAX_IMPORT_BYTES);
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError("bad_request", "Missing `file` field");
  if (file.size > MAX_IMPORT_BYTES) throw new ApiError("payload_too_large", "The file is larger than 10 MB", { code: "too_large" });
  const opts = importOptions.parse({
    dryRun: form.get("dryRun") !== "false",
    defaultPassword: form.get("defaultPassword") || undefined,
  });
  return ok(await importUsers(actor, await file.arrayBuffer(), opts));
});
