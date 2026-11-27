"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

const STORAGE_KEY = "engdeck.theme";
/** Previous brand keys, plus next-themes' default before we set storageKey. */
const LEGACY_KEYS = ["vertex.theme", "trail.theme", "projecty.theme", "theme"] as const;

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

export function ThemeProvider({ children, ...props }: React.ComponentProps<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider {...props} storageKey={STORAGE_KEY}>
      {children}
    </NextThemesProvider>
  );
}
