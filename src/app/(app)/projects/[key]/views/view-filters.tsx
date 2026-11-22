"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { CalendarDays, GanttChart, KanbanSquare, List, Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAppData } from "@/components/app-data";
import { PriorityIcon, TypeIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { LabelDTO } from "@/server/services/labels";
import type { MilestoneDTO } from "@/server/services/milestones";
import { metaLabel } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { useUrlState } from "../../../tasks/use-url-state";
import { VIEWS, type View } from "./constants";

const ICONS = { list: List, board: KanbanSquare, timeline: GanttChart, calendar: CalendarDays };
const ANY = "__any__";

export function ViewSwitcher({ projectKey, view }: { projectKey: string; view: View }) {
  const t = useTranslations("views");
  return (
    <nav aria-label={t("switcherLabel")} className="grid w-full grid-cols-2 gap-1 rounded-lg border bg-muted/50 p-1 sm:inline-flex sm:w-auto">
      {VIEWS.map((v) => {
        const Icon = ICONS[v];
        return (
          <Link
            key={v}
            aria-current={view === v ? "page" : undefined}
            href={`/projects/${projectKey}?tab=tasks${v === "list" ? "" : `&view=${v}`}`}
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring forced-colors:aria-[current=page]:border-b-2 forced-colors:aria-[current=page]:border-[Highlight]",
              view === v ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            <span>{t(v)}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function FilterSelect({ value, onChange, placeholder, children }: { value: string | null; onChange: (v: string | null) => void; placeholder: string; children: React.ReactNode }) {
  return (
    <Select value={value ?? ANY} onValueChange={(v) => onChange(v === ANY ? null : v)}>
      <SelectTrigger size="sm" className={cn("h-8 min-w-0 gap-1", value && "border-primary/40 bg-primary/5")}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{placeholder}</SelectItem>
        <SelectSeparator />
        {children}
      </SelectContent>
    </Select>
  );
}

/** Filters shared by the board, timeline and calendar views (kept in the URL). */
export function ViewFilters({ labels, milestones, members }: { labels: LabelDTO[]; milestones: MilestoneDTO[]; members: { id: number; displayName: string; avatarColor: string | null }[] }) {
  const t = useTranslations();
  const tv = useTranslations("views");
  const { meta } = useAppData();
  const { params, update, pending } = useUrlState();
  const urlQ = params.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  const [lastUrlQ, setLastUrlQ] = useState(urlQ);
  if (urlQ !== lastUrlQ) {
    setLastUrlQ(urlQ);
    setQ(urlQ);
  }
  useEffect(() => {
    if (q === (params.get("q") ?? "")) return;
    const id = setTimeout(() => update({ q: q.trim() || null }), 300);
    return () => clearTimeout(id);
  }, [q, params, update]);

  const get = (k: string) => params.get(k);
  const keys = ["q", "assignee", "label", "milestone", "type", "priority"];
  const has = keys.some((k) => get(k));

  return (
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
      <search className="contents">
        <div className="relative w-full lg:max-w-60">
          {pending ? (
            <Loader2 className="absolute top-1/2 start-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden="true" />
          ) : (
            <Search className="pointer-events-none absolute top-1/2 start-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          )}
          <Input
            type="search"
            aria-label={tv("searchPlaceholder")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tv("searchPlaceholder")}
            className="h-8 ps-8"
          />
        </div>
      </search>
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect value={get("assignee")} onChange={(v) => update({ assignee: v })} placeholder={tv("anyone")}>
          <SelectItem value="none">{t("common.unassigned")}</SelectItem>
          {members.map((u) => (
            <SelectItem key={u.id} value={String(u.id)}>
              <UserAvatar user={u} size="xs" />
              {u.displayName}
            </SelectItem>
          ))}
        </FilterSelect>
        {labels.length > 0 && (
          <FilterSelect value={get("label")} onChange={(v) => update({ label: v })} placeholder={tv("anyLabel")}>
            {labels.map((l) => (
              <SelectItem key={l.id} value={String(l.id)}>
                <span className="size-2 rounded-full" style={{ backgroundColor: l.color }} />
                {l.name}
              </SelectItem>
            ))}
          </FilterSelect>
        )}
        {milestones.length > 0 && (
          <FilterSelect value={get("milestone")} onChange={(v) => update({ milestone: v })} placeholder={tv("anyMilestone")}>
            <SelectItem value="none">{tv("noMilestone")}</SelectItem>
            {milestones.map((m) => (
              <SelectItem key={m.id} value={String(m.id)}>
                {m.name}
              </SelectItem>
            ))}
          </FilterSelect>
        )}
        <FilterSelect value={get("priority")} onChange={(v) => update({ priority: v })} placeholder={t("tasks.filters.anyPriority")}>
          {meta.priorities.map((p) => (
            <SelectItem key={p.id} value={String(p.id)}>
              <PriorityIcon priority={p} />
              {metaLabel(t, "priority", p)}
            </SelectItem>
          ))}
        </FilterSelect>
        <FilterSelect value={get("type")} onChange={(v) => update({ type: v })} placeholder={t("tasks.filters.anyType")}>
          {meta.types.map((ty) => (
            <SelectItem key={ty.id} value={String(ty.id)}>
              <TypeIcon type={ty} />
              {metaLabel(t, "type", ty)}
            </SelectItem>
          ))}
        </FilterSelect>
        {has && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-muted-foreground"
            onClick={() => {
              setQ("");
              update(Object.fromEntries(keys.map((k) => [k, null])));
            }}
          >
            <X />
            {t("common.clearFilters")}
          </Button>
        )}
      </div>
    </div>
  );
}
