import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { getActor } from "@/server/auth";
import { isLocale, LOCALE_COOKIE, negotiateLocale, type Locale } from "./config";

async function resolveLocale(): Promise<Locale> {
  const actor = await getActor().catch(() => null);
  if (isLocale(actor?.user.locale)) return actor.user.locale;
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;
  return negotiateLocale((await headers()).get("accept-language"));
}

export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
    timeZone: process.env.TZ || "Asia/Shanghai",
    now: new Date(),
  };
});
