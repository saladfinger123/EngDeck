"use client";

import { useEffect, useRef } from "react";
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
  const readyRef = useRef(false);
  useEffect(() => {
    if (!resolvedTheme) return;
    const root = document.documentElement;
    // After first paint only: skip the initial resolved theme so the first frame does not crossfade.
    if (!readyRef.current) {
      const id = window.requestAnimationFrame(() => {
        readyRef.current = true;
      });
      return () => window.cancelAnimationFrame(id);
    }
    root.classList.add("theme-switching");
    const timeout = window.setTimeout(() => {
      root.classList.remove("theme-switching");
    }, 220);
    return () => {
      window.clearTimeout(timeout);
      root.classList.remove("theme-switching");
    };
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
