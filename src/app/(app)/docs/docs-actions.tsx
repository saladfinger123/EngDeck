"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Clock, Eye, FileClock, History, Plus, Search, ShieldCheck, Sparkles, Star, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DocLintDialogButton } from "@/components/docs/doc-lint-dialog";
import { filterVisibleDocProjects } from "@/components/docs/tree";
import { DOC_TYPES } from "@/lib/doc-engineering";
import { cn } from "@/lib/utils";
import { useUrlState } from "../tasks/use-url-state";
import { useDocs } from "./docs-shell";

export { DocLintDialogButton };

const ALL = "__all__";

const VIEWS = [
  { view: "recent", icon: History, accent: "default" as const },
  { view: "ai_context", icon: Sparkles, accent: "agent" as const },
  { view: "baselines", icon: ShieldCheck, accent: "default" as const },
  { view: "drafts", icon: FileClock, accent: "default" as const },
  { view: "favorites", icon: Star, accent: "default" as const },
  { view: "following", icon: Eye, accent: "default" as const },
  { view: "visited", icon: Clock, accent: "default" as const },
] as const;

export function NewDocButton() {
  const t = useTranslations("docs");
  const { openCreate } = useDocs();
  return (
    <Button size="sm" onClick={() => openCreate()}>
      <Plus />
      {t("new")}
    </Button>
  );
}

export function DocsViewsNav({ activeView }: { activeView: string }) {
  const t = useTranslations("docs");
  const { treeCollapsed } = useDocs();

  return (
    <nav className={cn("flex flex-wrap items-center gap-1", !treeCollapsed && "md:hidden")}>
      {VIEWS.map((v) => (
        <Link
          key={v.view}
          href={v.view === "recent" ? "/docs" : `/docs?view=${v.view}`}
          aria-current={activeView === v.view ? "page" : undefined}
          className={cn(
            "relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm transition-colors",
            activeView === v.view
              ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <v.icon className={cn("size-3.5", v.accent === "agent" && "text-agent")} />
          {t(`views.${v.view}`)}
        </Link>
      ))}
    </nav>
  );
}

export function DocsFilterBar({
  initialQ,
  initialProjectId,
  initialDocType,
  initialIncludeSuperseded,
  activeView,
}: {
  initialQ: string;
  initialProjectId?: number;
  initialDocType?: string;
  initialIncludeSuperseded: boolean;
  activeView: string;
}) {
  const t = useTranslations("docs");
  const { data } = useDocs();
  const { update } = useUrlState();
  const [q, setQ] = useState(initialQ);

  const visibleProjects = useMemo(
    () => filterVisibleDocProjects(data.spaces.projects, data.nodes),
    [data.spaces.projects, data.nodes],
  );

  const hasFilters = Boolean(initialQ || initialProjectId || initialDocType || initialIncludeSuperseded);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form
        role="search"
        className="relative w-full sm:w-64"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: q.trim() || null });
        }}
      >
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onBlur={() => q.trim() !== initialQ && update({ q: q.trim() || null })}
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPlaceholder")}
          className="h-8 pl-8"
        />
      </form>

      <Select
        value={initialProjectId ? String(initialProjectId) : ALL}
        onValueChange={(v) => update({ projectId: v === ALL ? null : v })}
      >
        <SelectTrigger className="h-8 w-44 text-xs" aria-label={t("filters.project")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{t("filters.allProjects")}</SelectItem>
          {visibleProjects.map((p) => (
            <SelectItem key={p.id} value={String(p.id)}>
              {p.key} · {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={initialDocType || ALL}
        onValueChange={(v) => update({ docType: v === ALL ? null : v })}
      >
        <SelectTrigger className="h-8 w-40 text-xs" aria-label={t("filters.docType")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{t("filters.allDocTypes")}</SelectItem>
          {DOC_TYPES.map((dt) => (
            <SelectItem key={dt} value={dt}>
              {t(`engineering.docType.${dt}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Button
        type="button"
        variant={initialIncludeSuperseded ? "secondary" : "outline"}
        size="sm"
        className="h-8 text-xs"
        aria-pressed={initialIncludeSuperseded}
        onClick={() => {
          const next = !initialIncludeSuperseded;
          update({
            includeSuperseded: next ? "true" : null,
            ...(next && (activeView === "baselines" || activeView === "drafts") ? { view: null } : {}),
          });
        }}
      >
        {t("filters.includeSuperseded")}
      </Button>

      {hasFilters && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 text-xs text-muted-foreground"
          onClick={() => {
            setQ("");
            update({ q: null, projectId: null, docType: null, includeSuperseded: null });
          }}
        >
          <X className="size-3.5" />
          {t("filters.clear")}
        </Button>
      )}
    </div>
  );
}
