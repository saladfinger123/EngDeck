"use client";

import { flushSync } from "react-dom";
import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api-client";

function applyThemeTransition(
  value: "light" | "dark" | "system",
  setTheme: (theme: string) => void
) {
  if (
    typeof document !== "undefined" &&
    "startViewTransition" in document &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    document.documentElement.dataset.vxThemeTransition = "1";
    const vt = document.startViewTransition(() => {
      flushSync(() => setTheme(value));
    });
    void vt.finished.finally(() => {
      delete document.documentElement.dataset.vxThemeTransition;
    });
  } else {
    setTheme(value);
  }
}

export function ThemeToggle({
  signedIn = false,
  className,
}: {
  signedIn?: boolean;
  className?: string;
}) {
  const t = useTranslations("topbar");
  const { theme, setTheme } = useTheme();
  const options = [
    { value: "light", label: t("light"), icon: Sun },
    { value: "dark", label: t("dark"), icon: Moon },
    { value: "system", label: t("system"), icon: Monitor },
  ] as const;

  function choose(value: (typeof options)[number]["value"]) {
    applyThemeTransition(value, setTheme);
    if (signedIn) void api("/me", { method: "PATCH", body: { theme: value } }).catch(() => undefined);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("theme")}
          title={t("theme")}
          className={className}
        >
          <Sun className="dark:hidden" />
          <Moon className="hidden dark:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuLabel>{t("theme")}</DropdownMenuLabel>
        {options.map((o) => (
          <DropdownMenuItem key={o.value} onSelect={() => choose(o.value)}>
            <o.icon />
            <span className="flex-1">{o.label}</span>
            {theme === o.value && <Check className="size-4" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
