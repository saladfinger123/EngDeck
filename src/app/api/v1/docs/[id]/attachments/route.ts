import { requireActor } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { created, intParam, route } from "@/server/http";
import { addDocAttachment } from "@/server/services/attachments";

/** multipart/form-data with a `file` field — used by the wiki editor image upload. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  const form = await req.formData().catch(() => {
    throw new ApiError("bad_request", "Expected multipart/form-data");
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError("bad_request", "Missing `file` field");
  return created(await addDocAttachment(actor, intParam(id), file));
});
