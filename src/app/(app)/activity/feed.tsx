"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Activity, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ActivityFeed } from "@/components/activity-feed";
import { EmptyState } from "@/components/empty-state";
import type { ActivityDTO } from "@/server/services/activity";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { useUrlState } from "../tasks/use-url-state";

const KINDS = ["all", "task", "doc", "project"] as const;

export function FeedFilters({ projects }: { projects: { id: number; key: string; name: string; color: string | null }[] }) {
  const t = useTranslations("feed");
  const { params, update, pending } = useUrlState();
  const kind = params.get("kind") ?? "all";
  return (
    <div className={cn("flex flex-wrap items-center gap-3 transition-opacity", pending && "opacity-60")}>
      <div className="flex rounded-lg bg-muted p-0.5">
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => update({ kind: k === "all" ? null : k })}
            aria-pressed={kind === k}
            className={cn(
              "h-7 rounded-md px-3 text-sm transition-colors",
              kind === k ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(`kinds.${k}`)}
          </button>
        ))}
      </div>
      <Select value={params.get("project") ?? "all"} onValueChange={(v) => update({ project: v === "all" ? null : v })}>
        <SelectTrigger size="sm" className="w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("allProjects")}</SelectItem>
          {projects.map((p) => (
            <SelectItem key={p.id} value={String(p.id)}>
              <span className="size-2 rounded-full" style={{ backgroundColor: p.color ?? "#6366f1" }} aria-hidden="true" />
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="flex items-center gap-2">
        <Switch id="feed-mine" checked={params.get("mine") === "true"} onCheckedChange={(v) => update({ mine: v ? "true" : null })} />
        <Label htmlFor="feed-mine" className="font-normal">
          {t("mine")}
        </Label>
      </div>
    </div>
  );
}

function dayKey(d: Date | string) {
  const v = new Date(d);
  return `${v.getFullYear()}-${v.getMonth()}-${v.getDate()}`;
}

export function FeedList({ initial, query, pageSize }: { initial: ActivityDTO[]; query: string; pageSize: number }) {
  const t = useTranslations("feed");
  const tc = useTranslations("common");
  const format = useFormatter();
  const apiError = useApiError();
  const [items, setItems] = useState(initial);
  const [done, setDone] = useState(initial.length < pageSize);
  const [loading, setLoading] = useState(false);

  async function more() {
    const last = items[items.length - 1];
    if (!last) return;
    setLoading(true);
    try {
      const next = await api<ActivityDTO[]>(`/activity?${query}${query ? "&" : ""}before=${last.id}&limit=${pageSize}`);
      setItems((prev) => [...prev, ...next]);
      if (next.length < pageSize) setDone(true);
    } catch (err) {
      apiError.show(err);
    } finally {
      setLoading(false);
    }
  }

  if (!items.length) return <EmptyState icon={Activity} description={t("empty")} />;

  const groups: { key: string; date: Date; items: ActivityDTO[] }[] = [];
  for (const item of items) {
    const k = dayKey(item.createdAt);
    const g = groups[groups.length - 1];
    if (g?.key === k) g.items.push(item);
    else groups.push({ key: k, date: new Date(item.createdAt), items: [item] });
  }
  const todayDate = new Date();
  const today = dayKey(todayDate);
  const yest = new Date(todayDate);
  yest.setDate(yest.getDate() - 1);
  const yesterday = dayKey(yest);

  return (
    <div className="space-y-6">
      {groups.map((g, idx) => (
        <section key={g.key}>
          <h2 className="sticky top-14 z-10 -mx-1 mb-3 bg-background/90 px-1 py-1.5 text-xs font-medium text-muted-foreground backdrop-blur">
            {g.key === today ? tc("today") : g.key === yesterday ? tc("yesterday") : format.dateTime(g.date, { dateStyle: "full" })}
          </h2>
          <div
            className="rounded-xl border bg-card p-4 sm:p-5"
            style={idx >= 2 ? { contentVisibility: "auto", containIntrinsicBlockSize: "auto 12rem" } : undefined}
          >
            <ActivityFeed items={g.items} withTarget />
          </div>
        </section>
      ))}
      <div className="flex justify-center">
        {done ? (
          <p className="text-sm text-muted-foreground">{t("end")}</p>
        ) : (
          <Button variant="outline" size="sm" onClick={more} disabled={loading}>
            {loading && <Loader2 className="animate-spin" aria-hidden="true" />}
            {t("loadMore")}
          </Button>
        )}
      </div>
    </div>
  );
}
