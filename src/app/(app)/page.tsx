import Link from "next/link";
import { redirect } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { AlarmClock, ArrowRight, BellRing, CalendarRange, Eye, Hourglass, Inbox, FolderKanban, ListChecks, Activity, CircleDot, PenLine, CheckCheck } from "lucide-react";
import { getActor } from "@/server/auth";
import { getDashboard } from "@/server/services/dashboard";
import type { WaitingTaskDTO } from "@/server/services/follow-up-queues";
import { ActivityFeed } from "@/components/activity-feed";
import { EmptyState } from "@/components/empty-state";
import { TaskLine } from "@/components/task-row";
import { MobileQuickActions } from "@/components/mobile-quick-actions";
import { DashboardActions } from "./dashboard-actions";
import { Card, CardContent, CardHeader, CardTitle, CardAction } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export async function generateMetadata() {
  const t = await getTranslations("nav");
  return { title: t("dashboard") };
}

export default async function DashboardPage() {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const [data, t, format] = await Promise.all([getDashboard(actor), getTranslations(), getFormatter()]);
  const { counts } = data;
  const hour = Number(new Intl.DateTimeFormat("en", { hour: "numeric", hour12: false, timeZone: process.env.TZ || "Asia/Shanghai" }).format(new Date()));
  const greetingKey = hour < 12 ? "greetingMorning" : hour < 18 ? "greetingAfternoon" : "greetingEvening";

  const primary = [
    { key: "assigned", value: counts.assigned, icon: Inbox, href: "/tasks?scope=assigned", tone: "primary" },
    { key: "pendingReview", value: counts.pendingReview, icon: Eye, href: "/tasks?scope=reviewing", tone: "course" },
    { key: "overdue", value: counts.overdue, icon: AlarmClock, href: "/tasks?scope=assigned&due=overdue", tone: "danger" },
    { key: "dueSoon", value: counts.dueSoon, icon: CalendarRange, href: "/tasks?scope=assigned&due=week&sort=due", tone: "warning" },
  ] as const;
  const secondary = [
    { key: "inProgress", value: counts.inProgress, icon: CircleDot, href: "/tasks?scope=assigned" },
    { key: "created", value: counts.created, icon: PenLine, href: "/tasks?scope=created" },
    { key: "doneThisWeek", value: counts.doneThisWeek, icon: CheckCheck, href: "/tasks?scope=assigned&state=closed" },
    { key: "followUpDue", value: counts.followUpDue, icon: BellRing, href: "#follow-up-queue" },
    { key: "waiting", value: counts.waiting, icon: Hourglass, href: "#waiting-queue" },
  ] as const;
  const tones = {
    primary: "text-primary",
    course: "text-course",
    danger: "text-destructive",
    warning: "text-warning",
  };

  const waitingWarnCount = data.waitingQueue.filter((item) => item.waitingSlaLevel === "warn").length;
  const waitingEscalateCount = data.waitingQueue.filter((item) => item.waitingSlaLevel === "escalate").length;

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-8 p-4 pb-20 sm:p-6 sm:pb-20 md:pb-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <p className="text-sm text-muted-foreground">{format.dateTime(new Date(), { dateStyle: "full" })}</p>
          <h1 className="font-heading text-2xl font-semibold tracking-[-0.03em]">
            {t(`dashboard.${greetingKey}`, { name: actor.user.displayName })}
          </h1>
          <p className="text-sm text-muted-foreground">{t("dashboard.summary", { open: counts.assigned, review: counts.pendingReview })}</p>
        </div>
        <DashboardActions />
      </div>

      <div className="vx-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        {primary.map((s) => (
          <Link
            key={s.key}
            href={s.href}
            className="group relative overflow-hidden rounded-xl border border-border/80 bg-card/70 p-4 transition-colors hover:border-primary/35 hover:bg-card"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground">{t(`dashboard.${s.key}`)}</span>
              <span className={cn("specimen-plate", tones[s.tone])}>
                <s.icon className="size-3.5" />
              </span>
            </div>
            <p
              className={cn(
                "mt-3 font-heading text-3xl font-semibold tracking-tight tabular",
                s.tone === "danger" && s.value > 0 && "text-destructive",
              )}
            >
              {s.value}
            </p>
          </Link>
        ))}
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-2 border-y border-border/70 py-3 text-sm">
        {secondary.map((s) => (
          <Link key={s.key} href={s.href} className="inline-flex items-center gap-2 text-muted-foreground transition-colors hover:text-foreground">
            <s.icon className="size-4 text-course/70" />
            {t(`dashboard.${s.key}`)}
            <span className="font-semibold text-foreground tabular">{s.value}</span>
          </Link>
        ))}
      </div>

      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 space-y-6">
          {[
            {
              key: "upcoming",
              id: undefined,
              icon: ListChecks,
              title: t("dashboard.upcoming"),
              count: null as number | null,
              badgeTone: "",
              viewAllHref: "/tasks?scope=assigned&sort=due",
              items: data.upcoming,
              dateMode: "due" as const,
              emptyText: t("dashboard.upcomingEmpty"),
            },
            {
              key: "followUp",
              id: "follow-up-queue",
              icon: BellRing,
              title: t("dashboard.followUpQueue"),
              count: counts.followUpDue > 0 ? counts.followUpDue : null,
              badgeTone: "text-warning",
              viewAllHref: "/tasks?scope=all&followUp=due&sort=followUp",
              items: data.followUpQueue,
              dateMode: "followUp" as const,
              emptyText: t("dashboard.followUpEmpty"),
            },
            {
              key: "waiting",
              id: "waiting-queue",
              icon: Hourglass,
              title: t("dashboard.waitingQueue"),
              count: counts.waiting > 0 ? counts.waiting : null,
              badgeTone: "text-agent",
              viewAllHref: "/tasks?scope=all&waiting=true",
              items: data.waitingQueue,
              dateMode: "followUp" as const,
              emptyText: t("dashboard.waitingEmpty"),
            },
            {
              key: "review",
              id: undefined,
              icon: Eye,
              title: t("dashboard.reviewQueue"),
              count: counts.pendingReview > 0 ? counts.pendingReview : null,
              badgeTone: "text-course",
              viewAllHref: null as string | null,
              items: data.reviewQueue,
              dateMode: "due" as const,
              emptyText: t("dashboard.reviewEmpty"),
            },
          ]
            .sort((a, b) => Number(b.items.length > 0) - Number(a.items.length > 0))
            .map((q) => {
              const Icon = q.icon;
              if (q.items.length === 0) {
                return (
                  <section
                    key={q.key}
                    id={q.id}
                    className="scroll-mt-16 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border/70 bg-card/30 px-4 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Icon className="size-4 shrink-0 text-muted-foreground" />
                      <h2 className="font-heading font-medium tracking-tight text-foreground/90">{q.title}</h2>
                      <span className="truncate text-xs text-muted-foreground">— {q.emptyText}</span>
                    </div>
                    {q.viewAllHref && (
                      <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" asChild>
                        <Link href={q.viewAllHref}>
                          {t("common.viewAll")}
                          <ArrowRight />
                        </Link>
                      </Button>
                    )}
                  </section>
                );
              }
              return (
                <section key={q.key} id={q.id} className="scroll-mt-16 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-heading flex items-center gap-2 text-base font-medium tracking-tight">
                        <Icon className="size-4 text-muted-foreground" />
                        {q.title}
                      </h2>
                      {q.count !== null && (
                        <span className={cn("specimen-plate tabular", q.badgeTone)}>{q.count}</span>
                      )}
                      {q.key === "waiting" && waitingEscalateCount > 0 && (
                        <span className="specimen-plate text-destructive tabular">
                          {t("dashboard.slaEscalateCount", { count: waitingEscalateCount })}
                        </span>
                      )}
                      {q.key === "waiting" && waitingWarnCount > 0 && (
                        <span className="specimen-plate text-warning tabular">
                          {t("dashboard.slaWarnCount", { count: waitingWarnCount })}
                        </span>
                      )}
                    </div>
                    {q.viewAllHref && (
                      <Button variant="ghost" size="sm" asChild>
                        <Link href={q.viewAllHref}>
                          {t("common.viewAll")}
                          <ArrowRight />
                        </Link>
                      </Button>
                    )}
                  </div>
                  <div className="rounded-xl border border-border/80 bg-card/50">
                    <div className="vx-stagger divide-y divide-border/60">
                      {q.items.map((task) => {
                        if (q.key !== "waiting") {
                          return <TaskLine key={task.id} task={task} dateMode={q.dateMode} />;
                        }
                        const wt = task as WaitingTaskDTO;
                        return (
                          <div key={wt.id} className="flex flex-col justify-between gap-1 sm:flex-row sm:items-center sm:pe-3">
                            <div className="min-w-0 flex-1">
                              <TaskLine task={wt} dateMode={q.dateMode} />
                            </div>
                            <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 pb-2.5 ps-9 sm:px-0 sm:pb-0">
                              {wt.externalParty && (
                                <span className="rounded border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground/85">
                                  {wt.externalParty.shortCode || wt.externalParty.name}
                                </span>
                              )}
                              {wt.waitingSlaLevel === "escalate" && (
                                <span className="specimen-plate text-destructive tabular">
                                  {t("dashboard.slaEscalateBadge", { days: wt.waitingDays })}
                                </span>
                              )}
                              {wt.waitingSlaLevel === "warn" && (
                                <span className="specimen-plate text-warning tabular">
                                  {t("dashboard.slaWarnBadge", { days: wt.waitingDays })}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </section>
              );
            })}
        </div>

        <div className="min-w-0 space-y-6">
          <Card className="gap-3 border-border/80 bg-card/60 py-4 shadow-none">
            <CardHeader className="px-4">
              <CardTitle className="font-heading flex items-center gap-2 text-base tracking-tight">
                <FolderKanban className="size-4 text-muted-foreground" />
                {t("dashboard.recentProjects")}
              </CardTitle>
              <CardAction>
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/projects">
                    {t("common.viewAll")}
                    <ArrowRight />
                  </Link>
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-1 px-2">
              {data.recentProjects.length ? (
                <div className="vx-stagger space-y-1">
                  {data.recentProjects.map((p) => {
                    const pct = p.stats.total ? Math.round((p.stats.done / p.stats.total) * 100) : 0;
                    return (
                      <Link key={p.id} href={`/projects/${p.key}`} className="block rounded-lg px-2 py-2 transition-colors hover:bg-muted/60">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="flex size-7 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold text-white ring-1 ring-black/10 dark:ring-white/15"
                            style={{ backgroundColor: p.color ?? "var(--primary)" }}
                          >
                            {p.key.slice(0, 3)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{p.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {t("dashboard.openTasks", { count: p.stats.total - p.stats.done })} · {t("dashboard.progress", { percent: pct })}
                            </p>
                          </div>
                        </div>
                        <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, backgroundColor: p.color ?? "var(--primary)" }}
                          />
                        </div>
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <EmptyState compact icon={FolderKanban} description={t("dashboard.projectsEmpty")} />
              )}
            </CardContent>
          </Card>

          <Card className="gap-3 border-border/80 bg-card/60 py-4 shadow-none">
            <CardHeader className="px-4">
              <CardTitle className="font-heading flex items-center gap-2 text-base tracking-tight">
                <Activity className="size-4 text-muted-foreground" />
                {t("dashboard.activity")}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4">
              {data.activity.length ? (
                <ActivityFeed items={data.activity} withTarget />
              ) : (
                <EmptyState compact icon={Activity} description={t("dashboard.activityEmpty")} />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      <MobileQuickActions mode="dashboard" />
    </div>
  );
}
