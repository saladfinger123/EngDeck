import { requireActor } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { created, intParam, ok, route } from "@/server/http";
import { addDocAttachment, listDocAttachments } from "@/server/services/attachments";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await listDocAttachments(actor, intParam(id)));
});

/** multipart/form-data with a `file` field — used by the wiki editor image upload and original-files attachment panel. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  const form = await req.formData().catch(() => {
    throw new ApiError("bad_request", "Expected multipart/form-data");
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError("bad_request", "Missing `file` field");
  return created(await addDocAttachment(actor, intParam(id), file));
});
