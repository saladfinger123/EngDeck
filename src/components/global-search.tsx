"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";

const LazyGlobalSearchDialog = dynamic(
  () => import("./global-search-dialog").then((m) => m.GlobalSearchDialog),
  { ssr: false },
);

/** Top-bar search: opens a command palette (also on Ctrl/⌘ + K) across tasks, projects and docs. */
export function GlobalSearch() {
  const t = useTranslations("topbar");
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [isMac, setIsMac] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const platform = navigator.platform || navigator.userAgent;
      if (/Mac|iPod|iPhone|iPad/i.test(platform)) setIsMac(true);
    });
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setMounted(true);
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
        className="flex h-8 min-w-0 flex-1 items-center gap-2 sm:max-w-sm rounded-lg bg-muted/70 px-2.5 text-left text-sm text-muted-foreground transition-colors hover:bg-muted"
        aria-label={t("searchShort")}
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1 truncate">{t("search")}</span>
        <kbd className="hidden rounded border bg-background px-1.5 font-mono text-[10px] sm:inline">
          {isMac ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      {mounted && <LazyGlobalSearchDialog open={open} onOpenChange={setOpen} />}
    </>
  );
}
