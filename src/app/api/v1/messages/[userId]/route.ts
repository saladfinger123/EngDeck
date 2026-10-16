import { requireActor } from "@/server/auth";
import { intParam, ok, parseQuery, route } from "@/server/http";
import { getThread, threadQuery } from "@/server/services/messages";

/** Conversation with one user; marks their messages as read. */
export const GET = route<{ userId: string }>(async (req, { userId }) => {
  const actor = await requireActor();
  return ok(await getThread(actor, intParam(userId, "userId"), parseQuery(req, threadQuery)));
});
