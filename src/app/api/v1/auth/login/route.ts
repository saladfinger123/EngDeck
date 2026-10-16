import { cookies } from "next/headers";
import { z } from "zod";
import { createSession } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { authenticate, getUser } from "@/server/services/users";
import { LOCALE_COOKIE } from "@/i18n/config";

const input = z.object({ username: z.string().min(1), password: z.string().min(1) });

export const POST = route(async (req) => {
  const { username, password } = await parseBody(req, input);
  const user = await authenticate(username, password);
  await createSession(user.id);
  if (user.locale) (await cookies()).set(LOCALE_COOKIE, user.locale, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  return ok(await getUser(user.id));
});
