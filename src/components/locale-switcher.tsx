"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Check, Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api-client";
import { LOCALE_COOKIE, type Locale } from "@/i18n/config";

export const LOCALE_NAMES: Record<Locale, string> = { "zh-CN": "简体中文", en: "English" };

/** Saves to the user profile when signed in, otherwise to a cookie. */
export async function persistLocale(locale: Locale, signedIn: boolean) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
  if (signedIn) await api("/me", { method: "PATCH", body: { locale } }).catch(() => undefined);
}

export function LocaleSwitcher({ signedIn = false }: { signedIn?: boolean }) {
  const t = useTranslations("topbar");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();

  function choose(next: Locale) {
    if (next === locale) return;
    start(async () => {
      await persistLocale(next, signedIn);
      router.refresh();
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("language")} disabled={pending}>
          <Languages />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuLabel>{t("language")}</DropdownMenuLabel>
        {(Object.keys(LOCALE_NAMES) as Locale[]).map((l) => (
          <DropdownMenuItem key={l} onSelect={() => choose(l)}>
            <span className="flex-1">{LOCALE_NAMES[l]}</span>
            {l === locale && <Check className="size-4" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
