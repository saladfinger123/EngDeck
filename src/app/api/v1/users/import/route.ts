import { requireAdmin } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { ok, route } from "@/server/http";
import { importOptions, importUsers } from "@/server/services/user-import";

/** multipart/form-data: `file` (.xlsx), `dryRun` ("true" to only validate), `defaultPassword`. */
export const POST = route(async (req) => {
  const actor = await requireAdmin();
  const form = await req.formData().catch(() => {
    throw new ApiError("bad_request", "Expected multipart/form-data");
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError("bad_request", "Missing `file` field");
  if (file.size > 10 * 1024 * 1024) throw new ApiError("bad_request", "The file is larger than 10 MB", { code: "too_large" });
  const opts = importOptions.parse({
    dryRun: form.get("dryRun") !== "false",
    defaultPassword: form.get("defaultPassword") || undefined,
  });
  return ok(await importUsers(actor, await file.arrayBuffer(), opts));
});
