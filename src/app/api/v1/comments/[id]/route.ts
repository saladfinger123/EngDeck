import { requireActor } from "@/server/auth";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import { commentUpdateInput, deleteComment, updateComment } from "@/server/services/comments";

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateComment(actor, intParam(id), await parseBody(req, commentUpdateInput)));
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteComment(actor, intParam(id));
  return noContent();
});
