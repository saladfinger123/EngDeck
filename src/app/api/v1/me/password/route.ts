import { destroySession, requireActor } from "@/server/auth";
import { noContent, parseBody, route } from "@/server/http";
import { changePassword, changePasswordInput } from "@/server/services/users";

export const POST = route(async (req) => {
  const actor = await requireActor();
  await changePassword(actor, await parseBody(req, changePasswordInput));
  await destroySession();
  return noContent();
});
