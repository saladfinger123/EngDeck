"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { NotificationDTO } from "@/server/services/notifications";
import { api } from "@/lib/api-client";
import { NotificationItem } from "./notification-item";
import { CountBadge, useUnread, type UnreadCounts } from "./unread-provider";

export function NotificationBell() {
  const t = useTranslations("topbar");
  const tc = useTranslations("common");
  const { counts, set } = useUnread();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationDTO[] | null>(null);
  const ctrlRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      ctrlRef.current?.abort();
    };
  }, []);

  function load() {
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    api<NotificationDTO[]>("/notifications?limit=12", { signal: ctrl.signal })
      .then((data) => {
        if (!ctrl.signal.aborted) setItems(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setItems([]);
      });
  }

  async function markRead(body: { ids?: number[]; all?: boolean }) {
    const next = await api<UnreadCounts>("/notifications/read", { body }).catch(() => null);
    if (next) set(next);
    setItems((list) => list?.map((n) => (body.all || body.ids?.includes(n.id) ? { ...n, readAt: n.readAt ?? new Date() } : n)) ?? null);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          load();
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
      <PopoverContent align="end" className="w-[22rem] max-w-[calc(100vw-1rem)] gap-0 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-medium">{t("notifications")}</p>
          <Button variant="ghost" size="xs" disabled={!counts.notifications} onClick={() => markRead({ all: true })}>
            <CheckCheck aria-hidden="true" />
            {t("markAllRead")}
          </Button>
        </div>
        <ScrollArea className="max-h-[26rem]">
          <div className="p-1">
            {items === null ? (
              <div role="status" className="flex justify-center py-10">
                <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
                <span className="sr-only">{tc("loading")}</span>
              </div>
            ) : items.length === 0 ? (
              <p className="px-3 py-10 text-center text-sm text-muted-foreground">{t("noNotifications")}</p>
            ) : (
              items.map((n) => (
                <NotificationItem
                  key={n.id}
                  item={n}
                  compact
                  onOpen={(x) => {
                    if (!x.readAt) void markRead({ ids: [x.id] });
                    setOpen(false);
                  }}
                />
              ))
            )}
          </div>
        </ScrollArea>
        <div className="border-t p-1">
          <Button variant="ghost" size="sm" className="w-full" asChild onClick={() => setOpen(false)}>
            <Link href="/inbox">{t("openInbox")}</Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
