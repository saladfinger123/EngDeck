import { requireActor } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { created, ok, readLimitedFormData, route } from "@/server/http";
import { addAttachment, listAttachments, maxAttachmentBytes } from "@/server/services/attachments";
import { taskIdFor } from "@/server/services/tasks";

export const GET = route<{ task: string }>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await listAttachments(actor, task));
});

/** multipart/form-data with a `file` field. */
export const POST = route<{ task: string }>(async (req, { task }) => {
  const actor = await requireActor();
  const { id } = await taskIdFor(actor, task, { edit: true });
  const form = await readLimitedFormData(req, maxAttachmentBytes());
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError("bad_request", "Missing `file` field");
  return created(await addAttachment(actor, id, file));
});
