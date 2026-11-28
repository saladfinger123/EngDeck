import { ViewTransition } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { Activity, Archive, CalendarRange, ListChecks } from "lucide-react";
import { getActor, isAdmin } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { projectActivity } from "@/server/services/activity";
import { getTaskMeta } from "@/server/services/meta";
import { listLabels } from "@/server/services/labels";
import { listMilestones } from "@/server/services/milestones";
import { memberWorkload, projectTaskView, projectViewQuery } from "@/server/services/project-views";
import { projectWorkLogs } from "@/server/services/work-logs";
import { getProject, listMembers } from "@/server/services/projects";
import { listTaskFacetRows, listTasks, listTasksByIds, listTasksQuery, statusBreakdown } from "@/server/services/tasks";
import { ActivityFeed } from "@/components/activity-feed";
import { EmptyState } from "@/components/empty-state";
import { TaskLine } from "@/components/task-row";
import { UserAvatar } from "@/components/user-avatar";
import { TaskFilters } from "../../tasks/task-filters";
import { customFieldsForProject } from "@/server/services/custom-fields";
import { ProjectTaskTable } from "./project-task-table";
import { buildHeaderFacets, matchesHeaders, parseHeaderFilters } from "./task-header-filters";
import { listProjectDocRegister } from "@/server/services/docs";
import { listWeeklyReports, weekQuery, weekStartOf } from "@/server/services/weekly-reports";
import { StatusBar } from "./status-bar";
import { RANGES, VIEWS, type Range, type View } from "./views/constants";
import { ViewFilters, ViewSwitcher } from "./views/view-filters";
import { cn } from "@/lib/utils";

const TABS = ["overview", "tasks", "milestones", "hours", "docs", "reports", "members", "activity", "settings"] as const;
type Tab = (typeof TABS)[number];

async function loadProject(key: string) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  try {
    return { actor, project: await getProject(actor, key) };
  } catch (err) {
    if (err instanceof ApiError && err.code === "not_found") notFound();
    throw err;
  }
}

export async function generateMetadata({ params }: PageProps<"/projects/[key]">) {
  const { key } = await params;
  const actor = await getActor();
  const p = actor ? await getProject(actor, key).catch(() => null) : null;
  return { title: p?.name ?? key };
}

export default async function ProjectPage({ params, searchParams }: PageProps<"/projects/[key]">) {
  const { key } = await params;
  const sp = await searchParams;
  const { actor, project } = await loadProject(key);
  const t = await getTranslations("projects");
  const format = await getFormatter();
  const requested = (typeof sp.tab === "string" ? sp.tab : "overview") as Tab;
  const tab: Tab = TABS.includes(requested) && (requested !== "settings" || project.canManage) ? requested : "overview";
  const archived = project.status === "archived";
  const canEdit = !archived && (isAdmin(actor) || (!!project.myRole && project.myRole !== "viewer"));
  const fmtDate = (d: string) => {
    const [y, m, day] = d.split("-").map(Number);
    return format.dateTime(new Date(y, m - 1, day), { dateStyle: "medium" });
  };

  let tabPanel: React.ReactNode = null;
  if (tab === "overview") {
    tabPanel = <Overview actor={actor} project={project} />;
  } else if (tab === "tasks") {
    tabPanel = <ProjectTasks actor={actor} project={project} canEdit={canEdit} sp={sp} />;
  } else if (tab === "milestones") {
    const { LazyMilestonesPanel } = await import("./lazy-panels");
    tabPanel = (
      <LazyMilestonesPanel projectKey={project.key} milestones={await listMilestones(actor, project.id)} canEdit={canEdit} />
    );
  } else if (tab === "hours") {
    tabPanel = <ProjectHours actor={actor} project={project} canEdit={canEdit} sp={sp} />;
  } else if (tab === "docs") {
    const { LazyProjectDocs } = await import("./lazy-panels");
    tabPanel = (
      <LazyProjectDocs
        projectId={project.id}
        projectKey={project.key}
        nodes={await listProjectDocRegister(actor, project.id)}
        canCreate={!archived && project.myRole !== "viewer" && (project.myRole != null || actor.user.role === "super_admin")}
      />
    );
  } else if (tab === "reports") {
    tabPanel = <ProjectReports actor={actor} project={project} week={typeof sp.week === "string" ? sp.week : undefined} />;
  } else if (tab === "members") {
    const [{ LazyMembersPanel }, members, workload] = await Promise.all([
      import("./lazy-panels"),
      listMembers(actor, project.id),
      memberWorkload(actor, project.id),
    ]);
    tabPanel = (
      <LazyMembersPanel
        projectKey={project.key}
        members={members}
        canManage={project.canManage && !archived}
        workload={workload}
      />
    );
  } else if (tab === "activity") {
    tabPanel = <ProjectActivity actor={actor} projectId={project.id} />;
  } else if (tab === "settings" && project.canManage) {
    const { LazyProjectSettings, LazyProjectLabels } = await import("./lazy-panels");
    let labels: React.ReactNode = null;
    if (!archived) {
      labels = <LazyProjectLabels projectKey={project.key} labels={await listLabels(actor, project.id)} />;
    }
    tabPanel = (
      <div className="space-y-6">
        <LazyProjectSettings project={project} />
        {labels}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <span
            className="flex size-12 shrink-0 items-center justify-center rounded-xl text-sm font-semibold text-white shadow-sm"
            style={{ backgroundColor: project.color ?? "#6366f1" }}
          >
            {project.key.slice(0, 3)}
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{project.name}</h1>
              <span className="rounded-md border px-1.5 py-0.5 font-mono text-xs text-muted-foreground">{project.key}</span>
              {archived && (
                <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                  <Archive className="size-3" />
                  {t("archivedBadge")}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <UserAvatar user={project.owner} size="xs" />
                {project.owner?.displayName ?? "—"}
              </span>
              <span>{t("members", { count: project.stats.members })}</span>
              {(project.startDate || project.endDate) && (
                <span className="inline-flex items-center gap-1.5 tabular">
                  <CalendarRange className="size-3.5" />
                  {project.startDate ? fmtDate(project.startDate) : "…"} – {project.endDate ? fmtDate(project.endDate) : "…"}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {archived && (
        <div className="flex items-center gap-2 rounded-lg border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          <Archive className="size-4" />
          {t("archivedNotice")}
        </div>
      )}

      <nav className="-mx-1 flex gap-1 overflow-x-auto overflow-y-hidden border-b px-1">
        {TABS.filter((x) => x !== "settings" || project.canManage).map((x) => {
          const active = tab === x;
          return (
            <Link
              key={x}
              href={x === "overview" ? `/projects/${project.key}` : `/projects/${project.key}?tab=${x}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative -mb-px shrink-0 px-3 py-2.5 text-sm transition-colors",
                active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {active && (
                <ViewTransition name="vx-project-tab-ribbon" share="vx-ribbon-glide" default="none">
                  <span aria-hidden className="vx-ribbon absolute inset-x-2 bottom-0 h-0.5 rounded-full" />
                </ViewTransition>
              )}
              {t(`tabs.${x}`)}
            </Link>
          );
        })}
      </nav>

      <ViewTransition key={tab} name="vx-project-tab-panel" share="vx-vt-fade" enter="vx-vt-fade" default="none">
        {tabPanel}
      </ViewTransition>
    </div>
  );
}

type Actor = NonNullable<Awaited<ReturnType<typeof getActor>>>;
type Project = Awaited<ReturnType<typeof getProject>>;

async function Overview({ actor, project }: { actor: Actor; project: Project }) {
  const [t, meta, breakdown, recent, activity] = await Promise.all([
    getTranslations(),
    getTaskMeta(),
    statusBreakdown(actor, project.id),
    listTasks(actor, listTasksQuery.parse({ project: project.key, scope: "all", pageSize: "8" })),
    projectActivity(actor, project.id, { limit: 8 }),
  ]);
  const pct = project.stats.total ? Math.round((project.stats.done / project.stats.total) * 100) : 0;
  const segments = meta.statuses.map((s) => ({ ...s, count: breakdown.get(s.id) ?? 0 }));
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="min-w-0 space-y-6 lg:col-span-2">
        <section className="rounded-xl border bg-card p-5">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("projects.overview.progress")}</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight tabular">{pct}%</p>
            </div>
            <p className="text-sm text-muted-foreground tabular">
              {t("projects.tasksDone", { done: project.stats.done, total: project.stats.total })}
              {project.stats.overdue > 0 && (
                <span className="ml-2 font-medium text-destructive">{t("projects.overdueTasks", { count: project.stats.overdue })}</span>
              )}
            </p>
          </div>
          <StatusBar segments={segments} total={project.stats.total} />
        </section>
        <section className="rounded-xl border bg-card py-3">
          <h2 className="flex items-center gap-2 px-4 pb-2 text-sm font-medium">
            <ListChecks className="size-4 text-muted-foreground" />
            {t("projects.tabs.tasks")}
          </h2>
          {recent.items.length ? (
            <div className="px-1">
              {recent.items.map((task) => (
                <TaskLine key={task.id} task={task} showProject={false} />
              ))}
              <Link href={`/projects/${project.key}?tab=tasks`} className="block px-3 pt-2 text-sm text-primary hover:underline">
                {t("common.viewAll")}
              </Link>
            </div>
          ) : (
            <EmptyState compact icon={ListChecks} description={t("tasks.empty.all")} />
          )}
        </section>
      </div>
      <div className="min-w-0 space-y-6">
        <section className="rounded-xl border bg-card p-4">
          <h2 className="text-sm font-medium">{t("projects.overview.about")}</h2>
          <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">
            {project.description || t("projects.overview.noDescription")}
          </p>
        </section>
        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-medium">
            <Activity className="size-4 text-muted-foreground" />
            {t("projects.tabs.activity")}
          </h2>
          {activity.length ? <ActivityFeed items={activity} withTarget /> : <EmptyState compact description={t("activity.empty")} />}
        </section>
      </div>
    </div>
  );
}

type SearchParams = Record<string, string | string[] | undefined>;
const flat = (sp: SearchParams) => Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));

async function ProjectTasks({ actor, project, canEdit, sp }: { actor: Actor; project: Project; canEdit: boolean; sp: SearchParams }) {
  const raw = flat(sp);
  const view: View = VIEWS.includes(raw.view as View) ? (raw.view as View) : "list";
  if (view !== "list") {
    const parsed = projectViewQuery.safeParse(raw);
    const query = parsed.success ? parsed.data : projectViewQuery.parse({});
    const [data, members, t] = await Promise.all([
      projectTaskView(actor, project.id, { ...query, closedDays: view === "board" ? 30 : 3650 }),
      listMembers(actor, project.id),
      getTranslations("views"),
    ]);
    let panel: React.ReactNode = null;
    if (view === "board") {
      const { LazyBoardView } = await import("./views/lazy-views");
      panel = <LazyBoardView tasks={data.tasks} canEdit={canEdit} projectId={project.id} />;
    } else if (view === "timeline") {
      const { LazyTimelineView } = await import("./views/lazy-views");
      panel = <LazyTimelineView data={data} canEdit={canEdit} />;
    } else if (view === "calendar") {
      const { LazyCalendarView } = await import("./views/lazy-views");
      panel = <LazyCalendarView data={data} canEdit={canEdit} />;
    }
    return (
      <div className="space-y-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
          <ViewSwitcher projectKey={project.key} view={view} />
          <ViewFilters labels={data.labels} milestones={data.milestones} members={members} />
        </div>
        {!canEdit && <p className="text-xs text-muted-foreground">{t("readOnly")}</p>}
        <ViewTransition key={view} name="vx-project-task-view" share="vx-vt-fade" enter="vx-vt-fade" default="none">
          {panel}
        </ViewTransition>
      </div>
    );
  }
  const hierarchy = raw.hierarchy !== "0";
  const listRaw = { ...raw, scope: "all", project: project.key, ...(hierarchy ? { pageSize: "200" } : {}) };
  const parsed = listTasksQuery.safeParse(listRaw);
  const query = parsed.success ? parsed.data : listTasksQuery.parse({ scope: "all", project: project.key });
  let result: Awaited<ReturnType<typeof listTasks>>;
  let customFields: Awaited<ReturnType<typeof customFieldsForProject>>;
  let facetRows: Awaited<ReturnType<typeof listTaskFacetRows>>;
  let headerFilters: ReturnType<typeof parseHeaderFilters>;
  let headerFacets: ReturnType<typeof buildHeaderFacets>;
  if (!raw.hf) {
    [result, facetRows, customFields] = await Promise.all([
      listTasks(actor, query),
      listTaskFacetRows(actor, query),
      customFieldsForProject(actor, project.id),
    ]);
    headerFilters = parseHeaderFilters(raw.hf, customFields);
    headerFacets = buildHeaderFacets(facetRows, headerFilters, customFields);
  } else {
    [facetRows, customFields] = await Promise.all([
      listTaskFacetRows(actor, query),
      customFieldsForProject(actor, project.id),
    ]);
    headerFilters = parseHeaderFilters(raw.hf, customFields);
    headerFacets = buildHeaderFacets(facetRows, headerFilters, customFields);
    const matching = facetRows.filter((task) => matchesHeaders(task, headerFilters, customFields));
    const pageSize = Math.min(Math.max(query.pageSize ?? 50, 1), 200);
    const page = Math.min(Math.max(query.page ?? 1, 1), Math.max(1, Math.ceil(matching.length / pageSize)));
    const pageIds = matching.slice((page - 1) * pageSize, page * pageSize).map((t) => t.id);
    result = { items: await listTasksByIds(actor, pageIds), total: matching.length, page, pageSize };
  }
  const hasHeaderFilters = Object.keys(headerFilters).length > 0;
  const filtered = hasHeaderFilters || ["q", "status", "type", "priority", "assignee", "due", "followUp", "waiting", "level", "parent"].some((k) => raw[k]) || (raw.state && raw.state !== "open");
  let contextParents: Awaited<ReturnType<typeof listTasksByIds>> = [];
  if (hierarchy && result.items.length > 0) {
    const present = new Set(result.items.map((t) => t.id));
    const missingParentIds = [...new Set(result.items.map((t) => t.parentId).filter((pid): pid is number => pid != null && !present.has(pid)))];
    if (missingParentIds.length > 0) {
      contextParents = await listTasksByIds(actor, missingParentIds);
    }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start">
        <ViewSwitcher projectKey={project.key} view="list" />
        <div className="min-w-0 flex-1">
          <TaskFilters scope="all" lockedProject />
        </div>
      </div>
      <ViewTransition key={view} name="vx-project-task-view" share="vx-vt-fade" enter="vx-vt-fade" default="none">
        <ProjectTaskTable tasks={result.items} contextParents={contextParents} canEdit={canEdit} total={result.total} page={result.page} pageSize={result.pageSize} filtered={!!filtered} projectKey={project.key} hierarchy={hierarchy} customFields={customFields} headerFilters={headerFilters} headerFacets={headerFacets} hasHeaderFilters={hasHeaderFilters} />
      </ViewTransition>
    </div>
  );
}

function rangeDates(range: Range, raw: Record<string, string | undefined>) {
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const now = new Date();
  if (range === "custom") return { from: raw.from ?? null, to: raw.to ?? null };
  if (range === "all") return { from: null, to: null };
  if (range === "week") {
    const start = new Date(now);
    start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return { from: iso(start), to: iso(end) };
  }
  if (range === "last30") {
    const start = new Date(now);
    start.setDate(now.getDate() - 29);
    return { from: iso(start), to: iso(now) };
  }
  return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
}

async function ProjectHours({ actor, project, canEdit, sp }: { actor: Actor; project: Project; canEdit: boolean; sp: SearchParams }) {
  const raw = flat(sp);
  const valid = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
  const range: Range = raw.range === "custom" || (RANGES as readonly string[]).includes(raw.range ?? "") ? (raw.range as Range) : "month";
  const { from, to } = rangeDates(range, { from: valid(raw.from), to: valid(raw.to) });
  const user = raw.user && /^\d+$/.test(raw.user) ? Number(raw.user) : undefined;
  const [data, members, tasks] = await Promise.all([
    projectWorkLogs(actor, project.id, { from: from ?? undefined, to: to ?? undefined, user }),
    listMembers(actor, project.id),
    canEdit ? listTasks(actor, listTasksQuery.parse({ project: project.key, scope: "all", state: "open", sort: "key", pageSize: "200" })) : null,
  ]);
  const { LazyHoursPanel } = await import("./lazy-panels");
  return (
    <LazyHoursPanel
      projectKey={project.key}
      data={data}
      range={range}
      from={from}
      to={to}
      members={members}
      tasks={tasks?.items.map((x) => ({ id: x.id, key: x.key, title: x.title })) ?? []}
      canEdit={canEdit}
      canManage={project.canManage}
    />
  );
}

async function ProjectActivity({ actor, projectId }: { actor: Actor; projectId: number }) {
  const [items, t] = await Promise.all([projectActivity(actor, projectId, { limit: 100 }), getTranslations("activity")]);
  return (
    <div className="max-w-3xl rounded-xl border bg-card p-5">
      {items.length ? <ActivityFeed items={items} withTarget /> : <EmptyState compact icon={Activity} description={t("empty")} />}
    </div>
  );
}

async function ProjectReports({ actor, project, week }: { actor: Actor; project: Project; week?: string }) {
  const parsed = weekQuery.safeParse({ week });
  const start = parsed.success ? parsed.data.week : weekStartOf();
  const data = await listWeeklyReports(actor, project.id, start);
  const canWrite = project.status === "active" && project.myRole !== "viewer" && (project.myRole != null || actor.user.role === "super_admin");
  const { LazyWeeklyReports } = await import("./lazy-weekly-reports");
  return <LazyWeeklyReports projectKey={project.key} data={data} currentWeek={weekStartOf()} canWrite={canWrite} />;
}
