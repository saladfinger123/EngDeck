"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Bell, CheckCheck, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { EmptyState } from "@/components/empty-state";
import { NotificationItem } from "@/components/inbox/notification-item";
import { CountBadge, useUnread, type UnreadCounts } from "@/components/inbox/unread-provider";
import type { ConversationDTO } from "@/server/services/messages";
import type { NotificationDTO } from "@/server/services/notifications";
import type { ProposalDTO } from "@/server/services/proposals";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { Messages } from "./messages";
import { ProposalsPanel } from "./proposals-panel";

type CategoryFilter = "all" | "mentions" | "tasks" | "handoffs" | "docs";
const CATEGORIES: readonly CategoryFilter[] = ["all", "mentions", "tasks", "handoffs", "docs"];

export function InboxTabs({
  initialTab,
  notifications,
  conversations,
  withUser,
  initialProposals,
  initialPendingProposals,
}: {
  initialTab: "notifications" | "messages" | "proposals";
  notifications: NotificationDTO[];
  conversations: ConversationDTO[];
  withUser: number | null;
  initialProposals: ProposalDTO[];
  initialPendingProposals: number;
}) {
  const t = useTranslations("inbox");
  const { counts, set } = useUnread();
  const [tab, setTab] = useState(initialTab);
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
  const [pendingProposals, setPendingProposals] = useState(initialPendingProposals);

  if (prevInitialTab !== initialTab) {
    setPrevInitialTab(initialTab);
    setTab(initialTab);
  }

  function handleTabChange(next: string) {
    const valid = next === "messages" || next === "proposals" ? next : "notifications";
    setTab(valid);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (valid === "notifications") url.searchParams.delete("tab");
      else url.searchParams.set("tab", valid);
      if (valid !== "messages") url.searchParams.delete("with");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
  }

  return (
    <Tabs value={tab} onValueChange={handleTabChange}>
      <TabsList>
        <TabsTrigger value="notifications">
          {t("tabs.notifications")}
          <CountBadge count={counts.notifications} className="ml-1.5" />
        </TabsTrigger>
        <TabsTrigger value="messages">
          {t("tabs.messages")}
          <CountBadge count={counts.messages} className="ml-1.5" />
        </TabsTrigger>
        <TabsTrigger value="proposals" className="gap-1.5">
          <Sparkles className="size-3.5 text-agent" />
          {t("tabs.proposals")}
          <CountBadge count={pendingProposals} className="ml-0.5 bg-agent text-agent-foreground" />
        </TabsTrigger>
      </TabsList>
      <TabsContent value="notifications" className="pt-4">
        <NotificationList initial={notifications} onCounts={set} />
      </TabsContent>
      <TabsContent value="messages" className="pt-4">
        <Messages conversations={conversations} initialUser={withUser} />
      </TabsContent>
      <TabsContent value="proposals" className="pt-4">
        <ProposalsPanel
          initialItems={initialProposals}
          initialPendingCount={initialPendingProposals}
          onPendingCountChange={setPendingProposals}
        />
      </TabsContent>
    </Tabs>
  );
}

function NotificationList({ initial, onCounts }: { initial: NotificationDTO[]; onCounts: (c: UnreadCounts) => void }) {
  const t = useTranslations("inbox");
  const apiError = useApiError();
  const [items, setItems] = useState(initial);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [done, setDone] = useState(initial.length < 30);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const ctrlRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => ctrlRef.current?.abort();
  }, []);

  const fetchList = useCallback(
    async (opts: { unread: boolean; cat: CategoryFilter; before?: number; append?: boolean }) => {
      ctrlRef.current?.abort();
      const ctrl = new AbortController();
      ctrlRef.current = ctrl;
      if (opts.append) setLoading(true);
      else setRefreshing(true);
      try {
        const qs = new URLSearchParams({ limit: "30" });
        if (opts.unread) qs.set("unread", "true");
        if (opts.cat !== "all") qs.set("category", opts.cat);
        if (opts.before) qs.set("before", String(opts.before));
        const next = await api<NotificationDTO[]>(`/notifications?${qs}`, { signal: ctrl.signal });
        if (ctrl.signal.aborted) return;
        setItems((prev) => (opts.append ? [...prev, ...next] : next));
        setDone(next.length < 30);
      } catch (err) {
        if (!ctrl.signal.aborted) apiError.show(err);
      } finally {
        if (!ctrl.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [apiError],
  );

  async function markRead(body: { ids?: number[]; all?: boolean; unread?: boolean }) {
    const next = await api<UnreadCounts>("/notifications/read", { body }).catch((err) => {
      apiError.show(err);
      return null;
    });
    if (next) onCounts(next);
    setItems((list) => {
      const updated = list.map((n) => {
        if (body.all) return { ...n, readAt: n.readAt ?? new Date() };
        if (body.ids?.includes(n.id)) return { ...n, readAt: body.unread ? null : (n.readAt ?? new Date()) };
        return n;
      });
      return unreadOnly ? updated.filter((n) => !n.readAt) : updated;
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                void fetchList({ unread: unreadOnly, cat });
              }}
              className={cn(
                "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                category === cat
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {t(`categories.${cat}`)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 pr-1">
            <Switch
              id="unread-only"
              checked={unreadOnly}
              onCheckedChange={(v) => {
                setUnreadOnly(v);
                void fetchList({ unread: v, cat: category });
              }}
            />
            <Label htmlFor="unread-only" className="text-xs font-normal">
              {t("unreadOnly")}
            </Label>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void fetchList({ unread: unreadOnly, cat: category })}
            disabled={refreshing}
            aria-label={t("refresh")}
          >
            <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} />
          </Button>
          <Button variant="outline" size="sm" onClick={() => markRead({ all: true })} disabled={!items.some((n) => !n.readAt)}>
            <CheckCheck />
            {t("markAllRead")}
          </Button>
        </div>
      </div>

      {refreshing && items.length === 0 ? (
        <div role="status" className="flex justify-center rounded-xl border bg-card py-12">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : items.length ? (
        <div className="vx-stagger space-y-0.5 rounded-xl border bg-card p-1.5">
          {items.map((n) => (
            <NotificationItem
              key={n.id}
              item={n}
              onOpen={(x) => !x.readAt && void markRead({ ids: [x.id] })}
              onToggleRead={(x) => void markRead({ ids: [x.id], unread: Boolean(x.readAt) })}
            />
          ))}
        </div>
      ) : (
        <EmptyState icon={Bell} description={unreadOnly ? t("emptyUnread") : t("empty")} />
      )}
      {!done && items.length > 0 && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchList({ unread: unreadOnly, cat: category, before: items[items.length - 1].id, append: true })}
            disabled={loading}
          >
            {loading && <Loader2 className="animate-spin" />}
            {t("loadMore")}
          </Button>
        </div>
      )}
    </div>
  );
}
