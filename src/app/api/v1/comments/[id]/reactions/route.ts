import { requireActor } from "@/server/auth";
import { intParam, ok, parseBody, route } from "@/server/http";
import { reactionInput, toggleCommentReaction } from "@/server/services/comments";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await toggleCommentReaction(actor, intParam(id), await parseBody(req, reactionInput)));
});
