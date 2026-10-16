"use client";

import { useEffect } from "react";
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes";

const STORAGE_KEY = "vertex.theme";
/** Previous brand keys, plus next-themes' default before we set storageKey. */
const LEGACY_KEYS = ["trail.theme", "projecty.theme", "theme"] as const;

function migrateThemeKey() {
  if (typeof window === "undefined") return;
  try {
    if (localStorage.getItem(STORAGE_KEY) != null) return;
    for (const key of LEGACY_KEYS) {
      const legacy = localStorage.getItem(key);
      if (legacy == null) continue;
      localStorage.setItem(STORAGE_KEY, legacy);
      localStorage.removeItem(key);
      return;
    }
  } catch {
    // ignore quota / private mode
  }
}

migrateThemeKey();

function ThemeReadyClass() {
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    // Enable token crossfade after first paint so initial theme does not animate.
    const id = window.requestAnimationFrame(() => {
      document.documentElement.classList.add("theme-ready");
    });
    return () => window.cancelAnimationFrame(id);
  }, [resolvedTheme]);
  return null;
}

export function ThemeProvider({ children, ...props }: React.ComponentProps<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider {...props} storageKey={STORAGE_KEY}>
      <ThemeReadyClass />
      {children}
    </NextThemesProvider>
  );
}
