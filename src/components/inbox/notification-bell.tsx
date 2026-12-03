"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Bell, CheckCheck, Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { NotificationDTO } from "@/server/services/notifications";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { NotificationItem } from "./notification-item";
import { CountBadge, useUnread, type UnreadCounts } from "./unread-provider";

export function NotificationBell() {
  const t = useTranslations("topbar");
  const ti = useTranslations("inbox");
  const tc = useTranslations("common");
  const { counts, set } = useUnread();
  const [open, setOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [items, setItems] = useState<NotificationDTO[] | null>(null);
  const ctrlRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      ctrlRef.current?.abort();
    };
  }, []);

  const load = useCallback((onlyUnread: boolean) => {
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    setItems(null);
    const qs = onlyUnread ? "/notifications?limit=15&unread=true" : "/notifications?limit=15";
    api<NotificationDTO[]>(qs, { signal: ctrl.signal })
      .then((data) => {
        if (!ctrl.signal.aborted) setItems(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setItems([]);
      });
  }, []);

  async function markRead(body: { ids?: number[]; all?: boolean }) {
    const next = await api<UnreadCounts>("/notifications/read", { body }).catch(() => null);
    if (next) set(next);
    setItems((list) => {
      if (!list) return null;
      const updated = list.map((n) => (body.all || body.ids?.includes(n.id) ? { ...n, readAt: n.readAt ?? new Date() } : n));
      return unreadOnly ? updated.filter((n) => !n.readAt) : updated;
    });
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          load(unreadOnly);
        } else {
          ctrlRef.current?.abort();
          ctrlRef.current = null;
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={t("notifications")}>
          <Bell aria-hidden="true" />
          <CountBadge count={counts.notifications} className="absolute -top-0.5 -right-0.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        className="flex max-h-[min(32rem,calc(100dvh-5rem))] w-[min(24rem,calc(100vw-1rem))] flex-col gap-0 overflow-hidden p-0"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium">{t("notifications")}</p>
            <div className="inline-flex rounded-md bg-muted p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setUnreadOnly(false);
                  load(false);
                }}
                className={cn(
                  "rounded px-1.5 py-0.5 transition-colors",
                  !unreadOnly ? "bg-background font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {ti("all")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnreadOnly(true);
                  load(true);
                }}
                className={cn(
                  "rounded px-1.5 py-0.5 transition-colors",
                  unreadOnly ? "bg-background font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {ti("unread")}
              </button>
            </div>
          </div>
          <Button variant="ghost" size="xs" disabled={!counts.notifications} onClick={() => markRead({ all: true })}>
            <CheckCheck aria-hidden="true" />
            {t("markAllRead")}
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-1">
          {items === null ? (
            <div role="status" className="flex justify-center py-10">
              <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
              <span className="sr-only">{tc("loading")}</span>
            </div>
          ) : items.length === 0 ? (
            <p className="px-3 py-10 text-center text-sm text-muted-foreground">
              {unreadOnly ? ti("emptyUnread") : t("noNotifications")}
            </p>
          ) : (
            <div className="space-y-0.5">
              {items.map((n) => (
                <NotificationItem
                  key={n.id}
                  item={n}
                  compact
                  onOpen={(x) => {
                    if (!x.readAt) void markRead({ ids: [x.id] });
                    setOpen(false);
                  }}
                />
              ))}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1 border-t bg-popover p-1.5">
          <Button variant="ghost" size="sm" className="flex-1" asChild onClick={() => setOpen(false)}>
            <Link href="/inbox">{t("openInbox")}</Link>
          </Button>
          <Button variant="ghost" size="sm" className="shrink-0 gap-1.5" asChild onClick={() => setOpen(false)}>
            <Link href="/inbox?tab=messages">
              <Mail className="size-3.5" aria-hidden="true" />
              {ti("tabs.messages")}
              <CountBadge count={counts.messages} />
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
