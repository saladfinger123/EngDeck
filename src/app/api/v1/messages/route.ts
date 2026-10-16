import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { listConversations, sendMessage, sendMessageInput } from "@/server/services/messages";

export const GET = route(async () => {
  const actor = await requireActor();
  return ok(await listConversations(actor));
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await sendMessage(actor, await parseBody(req, sendMessageInput)));
});
