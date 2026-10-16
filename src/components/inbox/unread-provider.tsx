"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { api } from "@/lib/api-client";

export type UnreadCounts = { notifications: number; messages: number; total: number };

const ZERO: UnreadCounts = { notifications: 0, messages: 0, total: 0 };
const POLL_MS = 30_000;

const Ctx = createContext<{ counts: UnreadCounts; refresh: () => void; set: (c: UnreadCounts) => void }>({
  counts: ZERO,
  refresh: () => {},
  set: () => {},
});

export const useUnread = () => useContext(Ctx);

/** Keeps the unread badge current: polls while the tab is visible and re-checks on navigation. */
export function UnreadProvider({ initial, children }: { initial?: UnreadCounts; children: React.ReactNode }) {
  const [counts, setCounts] = useState<UnreadCounts>(initial ?? ZERO);
  const pathname = usePathname();
  const refresh = useCallback(() => {
    api<UnreadCounts>("/inbox/unread")
      .then(setCounts)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refresh();
  }, [pathname, refresh]);

  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && refresh();
    const id = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  return <Ctx.Provider value={{ counts, refresh, set: setCounts }}>{children}</Ctx.Provider>;
}

export function CountBadge({ count, className }: { count: number; className?: string }) {
  if (!count) return null;
  return (
    <span
      className={
        "inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular " +
        (className ?? "")
      }
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
