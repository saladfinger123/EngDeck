"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import {
  AlertTriangle,
  CalendarDays,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Loader2,
  NotebookPen,
  Pencil,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RelativeTime } from "@/components/date-label";
import { EmptyState } from "@/components/empty-state";
import { LazyRichTextEditor } from "@/components/rich-text/lazy-editor";
import { RichTextView, type JSONContent, type RichContent, type RichValue } from "@/components/rich-text/viewer";
import { UserAvatar } from "@/components/user-avatar";
import type { ProjectWeeklyRollup, WeeklyReportDraft, WeeklyReportsDTO } from "@/server/services/weekly-reports";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function shiftWeek(week: string, weeks: number) {
  const [y, m, d] = week.split("-").map(Number);
  const v = new Date(y, m - 1, d + weeks * 7);
  return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
}

/** 周报: one report per member per week, plus project-wide weekly rollup view. */
export function WeeklyReports({
  projectKey,
  data,
  currentWeek,
  canWrite,
}: {
  projectKey: string;
  data: WeeklyReportsDTO;
  currentWeek: string;
  canWrite: boolean;
}) {
  const t = useTranslations("reports");
  const format = useFormatter();
  const [view, setView] = useState<"reports" | "rollup">("reports");
  const mine = data.reports.find((r) => r.isMine);
  const others = data.reports.filter((r) => !r.isMine);
  const day = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const range = `${format.dateTime(day(data.weekStart), { month: "short", day: "numeric" })} – ${format.dateTime(day(data.weekEnd), { month: "short", day: "numeric", year: "numeric" })}`;
  const href = (week: string) => `/projects/${projectKey}?tab=reports${week === currentWeek ? "" : `&week=${week}`}`;
  const isCurrent = data.weekStart === currentWeek;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-lg border bg-card">
          <Button variant="ghost" size="icon-sm" asChild aria-label={t("prev")} title={t("prev")}>
            <Link href={href(shiftWeek(data.weekStart, -1))} scroll={false}>
              <ChevronLeft aria-hidden="true" />
            </Link>
          </Button>
          <span className="flex items-center gap-2 px-2 text-sm font-medium tabular">
            <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
            {range}
          </span>
          <Button variant="ghost" size="icon-sm" asChild aria-label={t("next")} title={t("next")}>
            <Link href={href(shiftWeek(data.weekStart, 1))} scroll={false}>
              <ChevronRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
        {!isCurrent && (
          <Button variant="outline" size="sm" asChild>
            <Link href={href(currentWeek)} scroll={false}>
              {t("thisWeek")}
            </Link>
          </Button>
        )}
        <div role="tablist" aria-label={t("tabs.label")} className="inline-flex rounded-lg border bg-muted/50 p-0.5">
          <button
            type="button"
            role="tab"
            aria-selected={view === "reports"}
            onClick={() => setView("reports")}
            className={cn(
              "h-7 rounded-md px-2.5 text-xs font-medium transition-colors",
              view === "reports" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t("tabs.individual")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "rollup"}
            onClick={() => setView("rollup")}
            className={cn(
              "h-7 rounded-md px-2.5 text-xs font-medium transition-colors",
              view === "rollup" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t("tabs.rollup")}
          </button>
        </div>
        <span className="ml-auto text-sm text-muted-foreground">{t("submitted", { count: data.reports.length })}</span>
      </div>

      {view === "rollup" ? (
        <ProjectRollupView projectKey={projectKey} weekStart={data.weekStart} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="min-w-0 space-y-4">
            {canWrite ? (
              <MyReport key={`${data.weekStart}-${mine?.updatedAt?.toString() ?? "new"}`} projectKey={projectKey} week={data.weekStart} report={mine} />
            ) : (
              <p className="rounded-lg border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground">{t("readOnly")}</p>
            )}
            {others.map((r, idx) => (
              <article
                key={r.id}
                className="rounded-xl border bg-card"
                style={idx >= 3 ? { contentVisibility: "auto", containIntrinsicBlockSize: "auto 14rem" } : undefined}
              >
                <header className="flex items-center gap-2.5 border-b px-4 py-2.5">
                  <UserAvatar user={r.user} size="md" />
                  <span className="text-sm font-medium">{r.user.displayName}</span>
                  <RelativeTime date={r.updatedAt} className="ml-auto text-xs text-muted-foreground" />
                </header>
                <div className="px-4 py-3">
                  <RichTextView content={r.content} />
                </div>
              </article>
            ))}
            {!data.reports.length && !canWrite && <EmptyState icon={NotebookPen} description={t("empty")} />}
          </div>
          <aside className="space-y-2 lg:sticky lg:top-20 lg:self-start">
            <h3 className="text-sm font-medium">{t("missing")}</h3>
            {data.missing.length ? (
              <ul className="space-y-1.5 rounded-xl border bg-card p-3">
                {data.missing.map((u) => (
                  <li key={u.id} className="flex items-center gap-2 text-sm">
                    <UserAvatar user={u} size="sm" />
                    <span className="truncate">{u.displayName}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 rounded-xl border bg-card p-3 text-sm text-muted-foreground">
                <CheckCheck className="size-4 text-emerald-500" aria-hidden="true" />
                {t("allSubmitted")}
              </p>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function ProjectRollupView({ projectKey, weekStart }: { projectKey: string; weekStart: string }) {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const locale = useLocale();
  const isZh = locale.startsWith("zh");
  const [state, setState] = useState<{ week: string; data: ProjectWeeklyRollup | null; error: boolean }>({
    week: weekStart,
    data: null,
    error: false,
  });

  useEffect(() => {
    const ctrl = new AbortController();
    api<ProjectWeeklyRollup>(`/projects/${projectKey}/weekly-reports/rollup?week=${encodeURIComponent(weekStart)}`, {
      signal: ctrl.signal,
    })
      .then((res) => setState({ week: weekStart, data: res, error: false }))
      .catch(() => {
        if (!ctrl.signal.aborted) setState({ week: weekStart, data: null, error: true });
      });
    return () => ctrl.abort();
  }, [projectKey, weekStart]);

  const loading = state.week !== weekStart || (!state.data && !state.error);
  const rollup = state.week === weekStart ? state.data : null;

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-xl border bg-card py-14 text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
        {tc("loading")}
      </div>
    );
  }

  if (state.error || !rollup) {
    return <EmptyState icon={NotebookPen} description={t("rollup.loadFailed")} />;
  }

  const mdHref = `/api/v1/projects/${encodeURIComponent(projectKey)}/weekly-reports/rollup?week=${encodeURIComponent(weekStart)}&format=md`;
  const xlsxHref = `/api/v1/projects/${encodeURIComponent(projectKey)}/weekly-reports/rollup?week=${encodeURIComponent(weekStart)}&format=xlsx&locale=${encodeURIComponent(locale)}`;

  const metrics = [
    { key: "completed", label: t("rollup.metrics.completed"), value: rollup.summary.completedCount, tone: "text-emerald-600 dark:text-emerald-400" },
    { key: "active", label: t("rollup.metrics.active"), value: rollup.summary.activeCount, tone: "text-foreground" },
    {
      key: "overdue",
      label: t("rollup.metrics.overdue"),
      value: rollup.summary.overdueCount,
      tone: rollup.summary.overdueCount > 0 ? "text-destructive" : "text-muted-foreground",
    },
    { key: "waiting", label: t("rollup.metrics.waiting"), value: rollup.summary.waitingCount, tone: "text-foreground" },
    {
      key: "waitingEscalate",
      label: t("rollup.metrics.waitingEscalate"),
      value: rollup.summary.waitingEscalateCount,
      tone: rollup.summary.waitingEscalateCount > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground",
    },
    { key: "hours", label: t("rollup.metrics.hours"), value: `${rollup.summary.totalHours}h`, tone: "text-primary" },
  ];

  const riskKindLabel = (kind: ProjectWeeklyRollup["risks"][number]["kind"]) => {
    if (kind === "overdue") return t("rollup.riskKinds.overdue");
    if (kind === "waiting_escalate") return t("rollup.riskKinds.waitingEscalate");
    return t("rollup.riskKinds.dependencyRisk");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold">{t("rollup.title")}</h3>
          <p className="text-xs text-muted-foreground">
            {t("rollup.weekStartHint", {
              day: rollup.weekStartDay === 0 ? t("rollup.sunday") : t("rollup.monday"),
            })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <a href={mdHref} download>
              <FileText className="size-4" aria-hidden="true" />
              {t("rollup.downloadMd")}
            </a>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={xlsxHref} download>
              <FileSpreadsheet className="size-4" aria-hidden="true" />
              {t("rollup.downloadXlsx")}
            </a>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {metrics.map((m) => (
          <div key={m.key} className="rounded-xl border bg-card p-3.5">
            <p className="text-xs text-muted-foreground">{m.label}</p>
            <p className={cn("mt-1.5 font-heading text-2xl font-semibold tabular", m.tone)}>{m.value}</p>
          </div>
        ))}
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t("rollup.byDiscipline")}</h3>
        {rollup.byDiscipline.length === 0 ? (
          <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">{tc("none")}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">{t("rollup.cols.discipline")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("rollup.cols.completed")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("rollup.cols.active")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("rollup.cols.overdue")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("rollup.cols.waiting")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("rollup.cols.hours")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rollup.byDiscipline.map((d) => (
                  <tr key={d.discipline ?? "__none__"} className="hover:bg-muted/30">
                    <td className="px-3 py-2 font-medium">
                      {isZh ? d.label : d.labelEn}
                      {d.discipline && <span className="ml-1.5 font-mono text-xs text-muted-foreground">{d.discipline}</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular">{d.completedCount}</td>
                    <td className="px-3 py-2 text-right tabular">{d.activeCount}</td>
                    <td className={cn("px-3 py-2 text-right tabular", d.overdueCount > 0 && "font-medium text-destructive")}>{d.overdueCount}</td>
                    <td className="px-3 py-2 text-right tabular">{d.waitingCount}</td>
                    <td className="px-3 py-2 text-right tabular">{d.hours}h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t("rollup.byMember")}</h3>
        {rollup.byMember.length === 0 ? (
          <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">{tc("none")}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">{t("rollup.cols.member")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("rollup.cols.completed")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("rollup.cols.active")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("rollup.cols.overdue")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("rollup.cols.hours")}</th>
                  <th className="px-3 py-2 text-left font-medium">{t("rollup.cols.reportStatus")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rollup.byMember.map((m, idx) => (
                  <tr key={m.user?.id ?? `unassigned-${idx}`} className="hover:bg-muted/30">
                    <td className="px-3 py-2">
                      {m.user ? (
                        <div className="flex items-center gap-2">
                          <UserAvatar user={m.user} size="xs" />
                          <span className="font-medium">{m.user.displayName}</span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">{t("rollup.unassigned")}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular">{m.completedCount}</td>
                    <td className="px-3 py-2 text-right tabular">{m.activeCount}</td>
                    <td className={cn("px-3 py-2 text-right tabular", m.overdueCount > 0 && "font-medium text-destructive")}>{m.overdueCount}</td>
                    <td className="px-3 py-2 text-right tabular">{m.hours}h</td>
                    <td className="px-3 py-2">
                      {m.user ? (
                        <div className="space-y-0.5">
                          <span
                            className={cn(
                              "inline-flex rounded px-1.5 py-0.5 text-[11px] font-medium",
                              m.reportSubmitted
                                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                : "bg-muted text-muted-foreground",
                            )}
                          >
                            {m.reportSubmitted ? t("rollup.reportSubmitted") : t("rollup.reportMissing")}
                          </span>
                          {m.reportSnippet && <p className="max-w-xs truncate text-xs text-muted-foreground">{m.reportSnippet}</p>}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <AlertTriangle className="size-4 text-amber-500" aria-hidden="true" />
          {t("rollup.risks")}
        </h3>
        {rollup.risks.length === 0 ? (
          <p className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">
            <CheckCheck className="size-4 text-emerald-500" aria-hidden="true" />
            {t("rollup.noRisks")}
          </p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {rollup.risks.map((r) => (
              <li key={`${r.id}-${r.kind}`} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                <Link href={`/tasks/${r.key}`} className="flex min-w-0 flex-1 items-center gap-2 hover:underline">
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">{r.key}</span>
                  <span className="truncate font-medium">{r.title}</span>
                </Link>
                <span
                  className={cn(
                    "shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-medium",
                    r.kind === "overdue"
                      ? "border-red-500/35 bg-red-500/10 text-red-700 dark:text-red-400"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400",
                  )}
                >
                  {riskKindLabel(r.kind)}
                </span>
                {r.assigneeName && <span className="text-xs text-muted-foreground">{r.assigneeName}</span>}
                {r.dueDate && <span className="font-mono text-xs text-muted-foreground tabular">{r.dueDate}</span>}
                {r.waitingDays > 0 && <span className="text-xs text-muted-foreground tabular">{r.waitingDays}d</span>}
                {r.detail && <p className="w-full text-xs text-muted-foreground">{r.detail}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function MyReport({ projectKey, week, report }: { projectKey: string; week: string; report?: WeeklyReportsDTO["reports"][number] }) {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const te = useTranslations("editor");
  const router = useRouter();
  const apiError = useApiError();
  const [editing, setEditing] = useState(false);
  const [seed, setSeed] = useState<{ content: RichContent; html: string | null; nonce: number }>({
    content: report?.content ?? null,
    html: report?.content ?? null,
    nonce: 0,
  });
  const [value, setValue] = useState<RichValue | null>(null);
  const [busy, setBusy] = useState<"save" | "draft" | null>(null);

  async function fill() {
    setBusy("draft");
    try {
      const d = await api<WeeklyReportDraft>(`/projects/${projectKey}/weekly-reports/draft?week=${week}`);
      const list = (items: WeeklyReportDraft["done"]) =>
        items.length
          ? `<ul>${items.map((i) => `<li><p><a href="/tasks/${esc(encodeURIComponent(i.key))}">${esc(i.key)}</a> ${esc(i.title)}</p></li>`).join("")}</ul>`
          : "<p></p>";
      const html = [
        `<h3>${esc(t("draft.done"))}</h3>${list(d.done)}`,
        `<h3>${esc(t("draft.inProgress"))}</h3>${list(d.inProgress)}`,
        `<h3>${esc(t("draft.upcoming"))}</h3>${list(d.upcoming)}`,
        `<h3>${esc(t("draft.risks"))}</h3><p></p>`,
      ].join("");

      const section = (heading: string, items: WeeklyReportDraft["done"]): JSONContent[] => [
        { type: "heading", attrs: { level: 3 }, content: heading ? [{ type: "text", text: heading }] : undefined },
        items.length
          ? {
              type: "bulletList",
              content: items.map((i) => ({
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      {
                        type: "text",
                        text: i.key,
                        marks: [{ type: "link", attrs: { href: `/tasks/${encodeURIComponent(i.key)}` } }],
                      },
                      { type: "text", text: ` ${i.title}` },
                    ],
                  },
                ],
              })),
            }
          : { type: "paragraph" },
      ];

      const doc: JSONContent = {
        type: "doc",
        content: [
          ...section(t("draft.done"), d.done),
          ...section(t("draft.inProgress"), d.inProgress),
          ...section(t("draft.upcoming"), d.upcoming),
          { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: t("draft.risks") }] },
          { type: "paragraph" },
        ],
      };

      setSeed((s) => ({ content: doc, html, nonce: s.nonce + 1 }));
      setValue(null);
    } catch (err) {
      apiError.show(err);
    } finally {
      setBusy(null);
    }
  }

  async function save(v: RichValue | null = value) {
    const html = v ? (v.empty ? "" : v.html) : (seed.html ?? "");
    if (!html && !report) return setEditing(false);
    setBusy("save");
    try {
      await api(`/projects/${projectKey}/weekly-reports`, { method: "PUT", body: { weekStart: week, content: html } });
      toast.success(html ? t("saved") : t("removed"));
      setEditing(false);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setBusy(null);
    }
  }

  if (editing) {
    return (
      <section className="space-y-2 rounded-xl border border-primary/30 bg-card p-3 ring-3 ring-primary/10">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">{t("mine")}</h3>
          <Button variant="outline" size="sm" onClick={fill} disabled={!!busy}>
            {busy === "draft" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
            {t("fillFromTasks")}
          </Button>
        </div>
        <LazyRichTextEditor key={seed.nonce} content={seed.content} autoFocus placeholder={t("placeholder")} onChange={setValue} onSubmit={(v) => save(v)} />
        <div className="flex items-center justify-end gap-2">
          <span className="mr-auto text-xs text-muted-foreground">{te("saveHint")}</span>
          <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
            {tc("cancel")}
          </Button>
          <Button size="sm" onClick={() => save()} disabled={!!busy}>
            {busy === "save" && <Loader2 className="animate-spin" aria-hidden="true" />}
            {tc("save")}
          </Button>
        </div>
      </section>
    );
  }

  if (!report) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="flex w-full items-center gap-3 rounded-xl border border-dashed px-4 py-5 text-left text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
      >
        <NotebookPen className="size-5 text-primary" aria-hidden="true" />
        {t("write")}
      </button>
    );
  }

  return (
    <article className="rounded-xl border bg-card">
      <header className="flex items-center gap-2.5 border-b px-4 py-2.5">
        <UserAvatar user={report.user} size="md" />
        <span className="text-sm font-medium">{t("mine")}</span>
        <RelativeTime date={report.updatedAt} className="text-xs text-muted-foreground" />
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setEditing(true)}>
          <Pencil aria-hidden="true" />
          {t("edit")}
        </Button>
      </header>
      <div className="px-4 py-3">
        <RichTextView content={report.content} />
      </div>
    </article>
  );
}
