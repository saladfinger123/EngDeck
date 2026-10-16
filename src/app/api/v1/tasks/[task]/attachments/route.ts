import { requireActor } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { created, ok, route } from "@/server/http";
import { addAttachment, listAttachments } from "@/server/services/attachments";

export const GET = route<{ task: string }>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await listAttachments(actor, decodeURIComponent(task)));
});

/** multipart/form-data with a `file` field. */
export const POST = route<{ task: string }>(async (req, { task }) => {
  const actor = await requireActor();
  const form = await req.formData().catch(() => {
    throw new ApiError("bad_request", "Expected multipart/form-data");
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError("bad_request", "Missing `file` field");
  return created(await addAttachment(actor, decodeURIComponent(task), file));
});
