import { cookies } from "next/headers";
import { requireActor } from "@/server/auth";
import { forbidden } from "@/server/errors";
import { ok, parseBody, route } from "@/server/http";
import { getUser, updateMe, updateMeInput } from "@/server/services/users";
import { LOCALE_COOKIE } from "@/i18n/config";

export const GET = route(async () => {
  const actor = await requireActor();
  return ok({ ...(await getUser(actor.user.id)), theme: actor.user.theme });
});

export const PATCH = route(async (req) => {
  const actor = await requireActor();
  if (actor.viaApiKey) throw forbidden("Account profile cannot be modified with an API key");
  const input = await parseBody(req, updateMeInput);
  const user = await updateMe(actor, input);
  if (input.locale) (await cookies()).set(LOCALE_COOKIE, input.locale, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  return ok({ ...user, theme: input.theme ?? actor.user.theme });
});
