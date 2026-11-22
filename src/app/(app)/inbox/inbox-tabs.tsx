"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { EmptyState } from "@/components/empty-state";
import { NotificationItem } from "@/components/inbox/notification-item";
import { CountBadge, useUnread, type UnreadCounts } from "@/components/inbox/unread-provider";
import type { ConversationDTO } from "@/server/services/messages";
import type { NotificationDTO } from "@/server/services/notifications";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { Messages } from "./messages";

export function InboxTabs({
  initialTab,
  notifications,
  conversations,
  withUser,
}: {
  initialTab: "notifications" | "messages";
  notifications: NotificationDTO[];
  conversations: ConversationDTO[];
  withUser: number | null;
}) {
  const t = useTranslations("inbox");
  const { counts, set } = useUnread();
  return (
    <Tabs defaultValue={initialTab}>
      <TabsList>
        <TabsTrigger value="notifications">
          {t("tabs.notifications")}
          <CountBadge count={counts.notifications} className="ml-1.5" />
        </TabsTrigger>
        <TabsTrigger value="messages">
          {t("tabs.messages")}
          <CountBadge count={counts.messages} className="ml-1.5" />
        </TabsTrigger>
      </TabsList>
      <TabsContent value="notifications" className="pt-4">
        <NotificationList initial={notifications} onCounts={set} />
      </TabsContent>
      <TabsContent value="messages" className="pt-4">
        <Messages conversations={conversations} initialUser={withUser} />
      </TabsContent>
    </Tabs>
  );
}

function NotificationList({ initial, onCounts }: { initial: NotificationDTO[]; onCounts: (c: UnreadCounts) => void }) {
  const t = useTranslations("inbox");
  const apiError = useApiError();
  const [items, setItems] = useState(initial);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [done, setDone] = useState(initial.length < 30);
  const [loading, setLoading] = useState(false);
  const shown = unreadOnly ? items.filter((n) => !n.readAt) : items;

  async function markRead(body: { ids?: number[]; all?: boolean }) {
    const next = await api<UnreadCounts>("/notifications/read", { body }).catch(() => null);
    if (next) onCounts(next);
    setItems((list) => list.map((n) => (body.all || body.ids?.includes(n.id) ? { ...n, readAt: n.readAt ?? new Date() } : n)));
  }

  async function more() {
    setLoading(true);
    try {
      const next = await api<NotificationDTO[]>(`/notifications?limit=30&before=${items[items.length - 1].id}`);
      setItems((p) => [...p, ...next]);
      if (next.length < 30) setDone(true);
    } catch (err) {
      apiError.show(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Switch id="unread-only" checked={unreadOnly} onCheckedChange={setUnreadOnly} />
          <Label htmlFor="unread-only" className="font-normal">
            {t("unreadOnly")}
          </Label>
        </div>
        <Button variant="outline" size="sm" onClick={() => markRead({ all: true })} disabled={!items.some((n) => !n.readAt)}>
          <CheckCheck />
          {t("markAllRead")}
        </Button>
      </div>
      {shown.length ? (
        <div className="vx-stagger space-y-0.5 rounded-xl border bg-card p-1.5">
          {shown.map((n) => (
            <NotificationItem key={n.id} item={n} onOpen={(x) => !x.readAt && void markRead({ ids: [x.id] })} />
          ))}
        </div>
      ) : (
        <EmptyState icon={Bell} description={unreadOnly ? t("emptyUnread") : t("empty")} />
      )}
      {!done && !unreadOnly && (
        <div className="flex justify-center">
          <Button variant="outline" size="sm" onClick={more} disabled={loading}>
            {loading && <Loader2 className="animate-spin" />}
            {t("loadMore")}
          </Button>
        </div>
      )}
    </div>
  );
}
