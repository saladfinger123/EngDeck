"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAppData } from "@/components/app-data";
import { SavedViewsBar } from "@/components/saved-views-bar";
import { PriorityIcon, StatusIcon, TypeIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import { formatDisciplineLabel, selectableDisciplines } from "@/lib/doc-engineering";
import { metaLabel } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { useUrlState } from "./use-url-state";

const ANY = "__any__";

function FilterSelect({
  value,
  onChange,
  placeholder,
  children,
  className,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  placeholder: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Select value={value ?? ANY} onValueChange={(v) => onChange(v === ANY ? null : v)}>
      <SelectTrigger size="sm" className={cn("h-8 min-w-0 gap-1", value && "border-primary/40 bg-primary/5", className)}>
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

export function TaskFilters({ scope, lockedProject }: { scope: string; lockedProject?: boolean }) {
  const t = useTranslations();
  const tf = useTranslations("tasks.filters");
  const locale = useLocale();
  const { meta, projects, users } = useAppData();
  const { params, update, pending } = useUrlState();
  const urlQ = params.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  const [lastUrlQ, setLastUrlQ] = useState(urlQ);
  if (urlQ !== lastUrlQ) {
    setLastUrlQ(urlQ);
    setQ(urlQ);
  }

  useEffect(() => {
    const current = params.get("q") ?? "";
    if (q === current) return;
    const id = setTimeout(() => update({ q: q.trim() || null }), 300);
    return () => clearTimeout(id);
  }, [q, params, update]);

  const get = (k: string) => params.get(k);
  const hasFilters = ["q", "project", "status", "type", "priority", "discipline", "assignee", "due", "followUp", "waiting", "externalPartyId", "level", "parent"].some((k) => (lockedProject && k === "project" ? false : get(k))) || (get("state") && get("state") !== "open");

  return (
    <div className="space-y-2.5">
      <SavedViewsBar lockedProject={lockedProject} />
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <search className="contents">
          <div className="relative w-full lg:max-w-xs">
            {pending ? (
              <Loader2 className="absolute top-1/2 start-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden="true" />
            ) : (
              <Search className="pointer-events-none absolute top-1/2 start-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            )}
            <Input
              type="search"
              aria-label={t("tasks.searchPlaceholder")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("tasks.searchPlaceholder")}
              className="h-8 ps-8"
            />
          </div>
        </search>
        <div className="flex flex-wrap items-center gap-2">
          {!lockedProject && (
            <FilterSelect value={get("project")} onChange={(v) => update({ project: v })} placeholder={tf("allProjects")}>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.key}>
                  <span className="size-2 rounded-full" style={{ backgroundColor: p.color ?? "#6366f1" }} />
                  {p.name}
                </SelectItem>
              ))}
            </FilterSelect>
          )}
          <Select
            value={get("status") ? `status:${get("status")}` : `state:${get("state") ?? "open"}`}
            onValueChange={(v) => {
              if (v.startsWith("state:")) {
                const st = v.slice(6);
                update({ status: null, state: st === "open" ? null : st });
              } else {
                update({ status: v.slice(7), state: null });
              }
            }}
          >
            <SelectTrigger size="sm" className={cn("h-8", (get("status") || (get("state") && get("state") !== "open")) && "border-primary/40 bg-primary/5")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="state:open">{tf("open")}</SelectItem>
              <SelectItem value="state:closed">{tf("closed")}</SelectItem>
              <SelectItem value="state:all">{tf("allStates")}</SelectItem>
              <SelectSeparator />
              {meta.statuses.map((s) => (
                <SelectItem key={s.id} value={`status:${s.id}`}>
                  <StatusIcon status={s} />
                  {metaLabel(t, "status", s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FilterSelect value={get("priority")} onChange={(v) => update({ priority: v })} placeholder={tf("anyPriority")}>
            {meta.priorities.map((p) => (
              <SelectItem key={p.id} value={String(p.id)}>
                <PriorityIcon priority={p} />
                {metaLabel(t, "priority", p)}
              </SelectItem>
            ))}
          </FilterSelect>
          <FilterSelect value={get("type")} onChange={(v) => update({ type: v })} placeholder={tf("anyType")}>
            {meta.types.map((ty) => (
              <SelectItem key={ty.id} value={String(ty.id)}>
                <TypeIcon type={ty} />
                {metaLabel(t, "type", ty)}
              </SelectItem>
            ))}
          </FilterSelect>
          <FilterSelect value={get("discipline")} onChange={(v) => update({ discipline: v })} placeholder={tf("anyDiscipline")}>
            {selectableDisciplines(meta.disciplines, get("discipline")).map((d) => (
              <SelectItem key={d.code} value={d.code}>
                {formatDisciplineLabel(d, locale)}
              </SelectItem>
            ))}
          </FilterSelect>
          {scope !== "assigned" && (
            <FilterSelect value={get("assignee")} onChange={(v) => update({ assignee: v })} placeholder={tf("anyone")}>
              <SelectItem value="none">{t("common.unassigned")}</SelectItem>
              {users.map((u) => (
                <SelectItem key={u.id} value={String(u.id)}>
                  <UserAvatar user={u} size="xs" />
                  {u.displayName}
                </SelectItem>
              ))}
            </FilterSelect>
          )}
          <FilterSelect value={get("due")} onChange={(v) => update({ due: v })} placeholder={tf("anyDue")}>
            <SelectItem value="overdue">{tf("overdue")}</SelectItem>
            <SelectItem value="week">{tf("week")}</SelectItem>
            <SelectItem value="none">{tf("noDue")}</SelectItem>
          </FilterSelect>
          <FilterSelect value={get("followUp")} onChange={(v) => update({ followUp: v })} placeholder={tf("anyFollowUp")}>
            <SelectItem value="due">{tf("followUpDue")}</SelectItem>
            <SelectItem value="overdue">{tf("followUpOverdue")}</SelectItem>
            <SelectItem value="today">{tf("followUpToday")}</SelectItem>
            <SelectItem value="week">{tf("followUpWeek")}</SelectItem>
            <SelectItem value="none">{tf("followUpNone")}</SelectItem>
          </FilterSelect>
          <FilterSelect value={get("waiting")} onChange={(v) => update({ waiting: v })} placeholder={tf("anyWaiting")}>
            <SelectItem value="true">{tf("waitingOnly")}</SelectItem>
            <SelectItem value="false">{tf("notWaiting")}</SelectItem>
          </FilterSelect>
          <FilterSelect value={get("level")} onChange={(v) => update({ level: v })} placeholder={tf("anyLevel")}>
            <SelectItem value="top">{tf("topOnly")}</SelectItem>
            <SelectItem value="sub">{tf("subOnly")}</SelectItem>
          </FilterSelect>
          <Select value={get("sort") ?? "updated"} onValueChange={(v) => update({ sort: v === "updated" ? null : v, order: null })}>
            <SelectTrigger size="sm" className="h-8">
              <span className="text-muted-foreground">{tf("sort")}:</span>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="updated">{tf("sortUpdated")}</SelectItem>
              <SelectItem value="created">{tf("sortCreated")}</SelectItem>
              <SelectItem value="due">{tf("sortDue")}</SelectItem>
              <SelectItem value="followUp">{tf("sortFollowUp")}</SelectItem>
              <SelectItem value="priority">{tf("sortPriority")}</SelectItem>
              <SelectItem value="key">{tf("sortKey")}</SelectItem>
            </SelectContent>
          </Select>
          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-muted-foreground"
              onClick={() => {
                setQ("");
                update({ q: null, project: lockedProject ? get("project") : null, status: null, type: null, priority: null, discipline: null, assignee: null, due: null, followUp: null, waiting: null, externalPartyId: null, level: null, parent: null, state: null, sv: null });
              }}
            >
              <X />
              {t("common.clearFilters")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
