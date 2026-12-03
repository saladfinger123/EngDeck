"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMessages, useTranslations } from "next-intl";
import {
  ArrowRight,
  BookOpen,
  FileSpreadsheet,
  GitBranch,
  LayoutDashboard,
  ListChecks,
  MessageSquare,
  Search,
  Shield,
  Sparkles,
  X,
} from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type CategoryId = "quickStart" | "tasks" | "hierarchy" | "collabReports" | "excel" | "docs" | "aiAdmin";
type TabId = "all" | CategoryId;

type CardCopy = { title: string; what: string; where: string; tip: string };
type SectionCopy = { shortTitle: string; title: string; summary: string; cards: Record<string, CardCopy> };

type GuideLink = {
  href: string;
  labelKey: string;
  adminOnly?: boolean;
};

type GuideCardSpec = {
  id: string;
  agentBadge?: boolean;
  adminBadge?: boolean;
};

type GuideSectionSpec = {
  id: CategoryId;
  icon: typeof LayoutDashboard;
  agentBadge?: boolean;
  adminBadge?: boolean;
  cards: GuideCardSpec[];
  links: GuideLink[];
};

const SECTIONS: GuideSectionSpec[] = [
  {
    id: "quickStart",
    icon: LayoutDashboard,
    cards: [
      { id: "followUpQueue" },
      { id: "waitingQueue" },
      { id: "reviewAndSearch" },
      { id: "savedViewsAndColumns" },
      { id: "mobileQuickBar" },
    ],
    links: [
      { href: "/", labelKey: "dashboard" },
      { href: "/tasks?scope=all&followUp=due&sort=followUp", labelKey: "followUpDue" },
      { href: "/tasks?scope=all&waiting=true", labelKey: "waitingExternal" },
      { href: "/search", labelKey: "globalSearch" },
    ],
  },
  {
    id: "tasks",
    icon: ListChecks,
    cards: [
      { id: "assigneeVsReviewer" },
      { id: "descVsFollowUp" },
      { id: "disciplineAndSourceRef" },
      { id: "markdownAndTables" },
      { id: "externalPartiesSla" },
      { id: "waitingAndClosure" },
      { id: "dependencyRisk" },
    ],
    links: [
      { href: "/tasks", labelKey: "allTasks" },
      { href: "/tasks?scope=reviewing", labelKey: "reviewingTasks" },
    ],
  },
  {
    id: "hierarchy",
    icon: GitBranch,
    cards: [
      { id: "splitWbs" },
      { id: "fourViews" },
      { id: "workflowGatesAndTemplates" },
      { id: "deleteProtection" },
    ],
    links: [
      { href: "/projects", labelKey: "projects" },
      { href: "/tasks?scope=all&level=top", labelKey: "topTasks" },
    ],
  },
  {
    id: "collabReports",
    icon: MessageSquare,
    cards: [
      { id: "commentsMentionsReactions" },
      { id: "handoffsAndWorkLogs" },
      { id: "workweekAndRollup" },
      { id: "inboxAndNotificationPrefs" },
    ],
    links: [
      { href: "/inbox", labelKey: "inboxHome" },
      { href: "/activity", labelKey: "activityFeed" },
      { href: "/settings", labelKey: "personalSettings" },
      { href: "/projects", labelKey: "projects" },
    ],
  },
  {
    id: "excel",
    icon: FileSpreadsheet,
    cards: [
      { id: "exportXlsx" },
      { id: "importTemplate" },
      { id: "keyUpsertCustomFields" },
    ],
    links: [
      { href: "/tasks", labelKey: "openListForExcel" },
      { href: "/projects", labelKey: "projects" },
    ],
  },
  {
    id: "docs",
    icon: BookOpen,
    agentBadge: true,
    cards: [
      { id: "explicitSave" },
      { id: "effectiveBaselines" },
      { id: "aiPinned", agentBadge: true },
      { id: "aiWritePolicy", agentBadge: true },
      { id: "kbLintAndAiAudit", agentBadge: true },
      { id: "wikiBacklinksDistill" },
      { id: "kbTrashExportTemplates" },
    ],
    links: [
      { href: "/docs", labelKey: "docsHome" },
      { href: "/docs?view=baselines", labelKey: "baselineDocs" },
      { href: "/docs?view=ai_context", labelKey: "aiPinnedDocs" },
      { href: "/docs?view=drafts", labelKey: "draftDocs" },
      { href: "/docs?view=trash", labelKey: "trashDocs" },
    ],
  },
  {
    id: "aiAdmin",
    icon: Sparkles,
    agentBadge: true,
    adminBadge: true,
    cards: [
      { id: "connectAgent", agentBadge: true },
      { id: "aiProposalsInbox", agentBadge: true },
      { id: "mcpBatchAndContext", agentBadge: true },
      { id: "mcpToolsetsPromptsResources", agentBadge: true },
      { id: "webhookFormats", adminBadge: true },
      { id: "adminQuick", adminBadge: true },
    ],
    links: [
      { href: "/inbox?tab=proposals", labelKey: "inboxProposals" },
      { href: "/api-keys", labelKey: "apiKeys" },
      { href: "/admin/users", labelKey: "adminUsers", adminOnly: true },
      { href: "/admin/departments", labelKey: "adminDepartments", adminOnly: true },
      { href: "/admin/task-config", labelKey: "adminTaskConfig", adminOnly: true },
      { href: "/admin/webhooks", labelKey: "adminWebhooks", adminOnly: true },
    ],
  },
];

const TABS: TabId[] = ["all", "quickStart", "tasks", "hierarchy", "collabReports", "excel", "docs", "aiAdmin"];

export function GuideClient({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations("guide");
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<TabId>("all");
  const needle = query.trim().toLowerCase();

  const messages = useMessages() as unknown as {
    guide: {
      sections: Record<CategoryId, SectionCopy>;
      links: Record<string, string>;
    };
  };
  const sectionsCopy = messages.guide.sections;
  const linksCopy = messages.guide.links;

  const visibleSections = useMemo(() => {
    return SECTIONS.filter((sec) => activeTab === "all" || sec.id === activeTab)
      .map((sec) => {
        const copy = sectionsCopy[sec.id];
        const secHit =
          !needle ||
          copy.title.toLowerCase().includes(needle) ||
          copy.summary.toLowerCase().includes(needle);
        const cards = sec.cards.filter((card) => {
          if (secHit) return true;
          const c = copy.cards[card.id];
          if (!c) return false;
          return `${c.title} ${c.what} ${c.where} ${c.tip}`.toLowerCase().includes(needle);
        });
        return { ...sec, copy, cards };
      })
      .filter((sec) => sec.cards.length > 0);
  }, [activeTab, needle, sectionsCopy]);

  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-xl border bg-card p-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            className="ps-9 pe-8"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("clearSearch")}
              className="absolute top-1/2 end-2.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t("tabsLabel")}>
          {TABS.map((tab) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span>{t(`tabs.${tab}`)}</span>
                {tab === "aiAdmin" && (
                  <span
                    className={cn(
                      "rounded px-1 text-[10px]",
                      active ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {t("adminBadge")}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {visibleSections.length === 0 ? (
        <EmptyState
          icon={Search}
          title={t("emptyTitle")}
          description={t("emptyBody")}
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setQuery("");
                setActiveTab("all");
              }}
            >
              {t("resetFilters")}
            </Button>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[13.5rem_minmax(0,1fr)]">
          <aside className="hidden lg:block lg:sticky lg:top-20 lg:self-start">
            <nav aria-label={t("tocTitle")} className="rounded-xl border bg-card p-3">
              <p className="mb-2 px-2 text-xs font-medium text-muted-foreground">{t("tocTitle")}</p>
              <ul className="space-y-0.5">
                {visibleSections.map((sec) => {
                  const Icon = sec.icon;
                  return (
                    <li key={sec.id}>
                      <a
                        href={`#guide-${sec.id}`}
                        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <Icon className="size-3.5 shrink-0" />
                        <span className="truncate">{sec.copy.shortTitle}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </aside>

          <div className="min-w-0 space-y-8">
            {visibleSections.map((sec) => {
              const Icon = sec.icon;
              const links = sec.links.filter((l) => !l.adminOnly || isAdmin);
              return (
                <section key={sec.id} id={`guide-${sec.id}`} className="scroll-mt-20 space-y-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Icon className="size-4 text-primary" />
                      <h2 className="text-lg font-semibold tracking-tight">{sec.copy.title}</h2>
                      {sec.agentBadge && (
                        <span className="inline-flex items-center gap-1 rounded border border-agent/35 bg-agent/10 px-1.5 py-0.5 text-[11px] font-medium text-agent">
                          <Sparkles className="size-3" />
                          {t("agentTag")}
                        </span>
                      )}
                      {sec.adminBadge && (
                        <span className="inline-flex items-center gap-1 rounded border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                          <Shield className="size-3" />
                          {t("adminBadge")}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">{sec.copy.summary}</p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {sec.cards.map((card) => {
                      const c = sec.copy.cards[card.id];
                      if (!c) return null;
                      return (
                        <article
                          key={card.id}
                          className={cn(
                            "flex flex-col justify-between gap-3 rounded-xl border bg-card p-4",
                            card.agentBadge && "border-agent/25",
                          )}
                        >
                          <div className="space-y-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-semibold">{c.title}</h3>
                              {card.agentBadge && (
                                <span className="inline-flex items-center gap-1 rounded border border-agent/35 bg-agent/10 px-1.5 py-0.5 text-[10px] font-medium text-agent">
                                  {t("agentTag")}
                                </span>
                              )}
                              {card.adminBadge && (
                                <span className="inline-flex items-center gap-1 rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                  {t("adminBadge")}
                                </span>
                              )}
                            </div>
                            <dl className="space-y-1.5 text-sm leading-relaxed">
                              <div>
                                <dt className="inline font-medium text-foreground">{t("labels.what")}：</dt>
                                <dd className="inline text-muted-foreground">{c.what}</dd>
                              </div>
                              <div>
                                <dt className="inline font-medium text-foreground">{t("labels.where")}：</dt>
                                <dd className="inline text-muted-foreground">{c.where}</dd>
                              </div>
                            </dl>
                          </div>
                          <p className="rounded-lg bg-muted/50 px-2.5 py-1.5 text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">{t("labels.tip")}：</span>
                            {c.tip}
                          </p>
                        </article>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {links.map((l) => (
                      <Button key={l.href + l.labelKey} asChild variant="outline" size="sm">
                        <Link href={l.href}>
                          <span>{linksCopy[l.labelKey] ?? l.labelKey}</span>
                          <ArrowRight className="size-3.5" />
                        </Link>
                      </Button>
                    ))}
                    {sec.id === "aiAdmin" && !isAdmin && (
                      <span className="text-xs text-muted-foreground">{t("adminContactNote")}</span>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
