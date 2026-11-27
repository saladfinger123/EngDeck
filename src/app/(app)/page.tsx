import Link from "next/link";
import { redirect } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { AlarmClock, ArrowRight, BellRing, CalendarRange, Eye, Hourglass, Inbox, FolderKanban, ListChecks, Activity, CircleDot, PenLine, CheckCheck } from "lucide-react";
import { getActor } from "@/server/auth";
import { getDashboard } from "@/server/services/dashboard";
import { ActivityFeed } from "@/components/activity-feed";
import { EmptyState } from "@/components/empty-state";
import { PriorityIcon, StatusBadge } from "@/components/task-badges";
import { TaskLine } from "@/components/task-row";
import { UserAvatar } from "@/components/user-avatar";
import { DashboardActions } from "./dashboard-actions";
import { Card, CardContent, CardHeader, CardTitle, CardAction } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { daysFromToday } from "@/lib/labels";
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

  return (
    <div className="mx-auto w-full max-w-7xl space-y-8 p-4 sm:p-6 lg:p-8">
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

      <div className="grid min-w-0 gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-heading flex items-center gap-2 text-base font-medium tracking-tight">
                <ListChecks className="size-4 text-muted-foreground" />
                {t("dashboard.upcoming")}
              </h2>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/tasks?scope=assigned&sort=due">
                  {t("common.viewAll")}
                  <ArrowRight />
                </Link>
              </Button>
            </div>
            <div className="rounded-xl border border-border/80 bg-card/50">
              {data.upcoming.length ? (
                <div className="vx-stagger divide-y divide-border/60">
                  {data.upcoming.map((task) => (
                    <TaskLine key={task.id} task={task} />
                  ))}
                </div>
              ) : (
                <EmptyState compact icon={CalendarRange} description={t("dashboard.upcomingEmpty")} />
              )}
            </div>
          </section>

          <section id="follow-up-queue" className="scroll-mt-16 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-heading flex items-center gap-2 text-base font-medium tracking-tight">
                  <BellRing className="size-4 text-muted-foreground" />
                  {t("dashboard.followUpQueue")}
                </h2>
                {counts.followUpDue > 0 && (
                  <span className="specimen-plate text-warning tabular">{counts.followUpDue}</span>
                )}
              </div>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/tasks?scope=all&followUp=due&sort=followUp">
                  {t("common.viewAll")}
                  <ArrowRight />
                </Link>
              </Button>
            </div>
            <div className="rounded-xl border border-border/80 bg-card/50">
              {data.followUpQueue.length ? (
                <div className="vx-stagger divide-y divide-border/60">
                  {data.followUpQueue.map((task) => (
                    <TaskLine key={task.id} task={task} />
                  ))}
                </div>
              ) : (
                <EmptyState compact icon={BellRing} description={t("dashboard.followUpEmpty")} />
              )}
            </div>
          </section>

          <section id="waiting-queue" className="scroll-mt-16 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-heading flex items-center gap-2 text-base font-medium tracking-tight">
                  <Hourglass className="size-4 text-muted-foreground" />
                  {t("dashboard.waitingQueue")}
                </h2>
                {counts.waiting > 0 && (
                  <span className="specimen-plate text-agent tabular">{counts.waiting}</span>
                )}
              </div>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/tasks?scope=all&waiting=true">
                  {t("common.viewAll")}
                  <ArrowRight />
                </Link>
              </Button>
            </div>
            <div className="rounded-xl border border-border/80 bg-card/50">
              {data.waitingQueue.length ? (
                <div className="vx-stagger divide-y divide-border/60">
                  {data.waitingQueue.map((task) => {
                    const waitingDays = task.waitingSince ? Math.max(0, -daysFromToday(task.waitingSince)) : null;
                    return (
                      <Link
                        key={task.id}
                        href={`/tasks/${task.key}`}
                        className="group flex min-w-0 items-center gap-2 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/60 sm:gap-3 sm:px-3"
                      >
                        <PriorityIcon priority={task.priority} />
                        <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground sm:w-16">{task.key}</span>
                        <span className="min-w-0 flex-1 truncate text-sm">{task.title}</span>
                        {task.waitingOn && (
                          <span
                            className="inline-flex max-w-36 shrink-0 items-center truncate rounded-md border border-border bg-secondary px-2 py-0.5 text-xs text-secondary-foreground"
                            title={task.waitingOn}
                          >
                            {task.waitingOn}
                          </span>
                        )}
                        {waitingDays !== null && (
                          <span className="shrink-0 text-xs text-muted-foreground tabular">
                            {t("tasks.waitingDays", { days: waitingDays })}
                          </span>
                        )}
                        <StatusBadge status={task.status} className="hidden sm:inline-flex" />
                        <UserAvatar user={task.assignee} size="sm" />
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <EmptyState compact icon={Hourglass} description={t("dashboard.waitingEmpty")} />
              )}
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <h2 className="font-heading flex items-center gap-2 text-base font-medium tracking-tight">
                <Eye className="size-4 text-muted-foreground" />
                {t("dashboard.reviewQueue")}
              </h2>
              {counts.pendingReview > 0 && (
                <span className="specimen-plate text-course tabular">{counts.pendingReview}</span>
              )}
            </div>
            <div className="rounded-xl border border-border/80 bg-card/50">
              {data.reviewQueue.length ? (
                <div className="vx-stagger divide-y divide-border/60">
                  {data.reviewQueue.map((task) => (
                    <TaskLine key={task.id} task={task} />
                  ))}
                </div>
              ) : (
                <EmptyState compact icon={CheckCheck} description={t("dashboard.reviewEmpty")} />
              )}
            </div>
          </section>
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
    </div>
  );
}
