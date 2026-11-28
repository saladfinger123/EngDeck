import { ViewTransition } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getActor } from "@/server/auth";
import { listTasks, listTasksQuery, myTaskCounts } from "@/server/services/tasks";
import { PageHeader } from "@/components/page-header";
import { TaskFilters } from "./task-filters";
import { TaskTable } from "./task-table";
import { cn } from "@/lib/utils";

export async function generateMetadata() {
  const t = await getTranslations("tasks");
  return { title: t("title") };
}

const SCOPES = ["assigned", "created", "reviewing", "all"] as const;

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const raw = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]),
  ) as Record<string, string | undefined>;
  const parsed = listTasksQuery.safeParse({ scope: "assigned", ...raw });
  const query = parsed.success ? parsed.data : listTasksQuery.parse({ scope: "assigned" });
  const [result, counts, t] = await Promise.all([listTasks(actor, query), myTaskCounts(actor), getTranslations("tasks")]);

  const filterKeys = ["q", "project", "status", "type", "priority", "assignee", "due", "followUp", "waiting", "level", "parent"] as const;
  const filtered = filterKeys.some((k) => raw[k]) || (raw.state && raw.state !== "open");
  const scopeCount: Partial<Record<(typeof SCOPES)[number], number>> = {
    assigned: counts.assigned,
    created: counts.created,
    reviewing: counts.reviewing,
  };

  const scopeHref = (scope: string) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(raw)) if (v && k !== "scope" && k !== "page") params.set(k, v);
    params.set("scope", scope);
    return `/tasks?${params}`;
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title={t("title")} description={t("subtitle")} />
      <nav className="-mx-1 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border/80 px-1" aria-label={t("title")}>
        {SCOPES.map((scope) => {
          const active = query.scope === scope;
          return (
            <Link
              key={scope}
              href={scopeHref(scope)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative -mb-px flex shrink-0 items-center gap-2 px-3 py-2.5 text-sm transition-colors",
                active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {active && (
                <ViewTransition name="vx-tasks-scope-ribbon" share="vx-ribbon-glide" default="none">
                  <span aria-hidden className="vx-ribbon absolute inset-x-2 bottom-0 h-0.5 rounded-full" />
                </ViewTransition>
              )}
              {t(`scope.${scope}`)}
              {scopeCount[scope] != null && (
                <span className={cn("specimen-plate tabular", active ? "text-course" : "text-muted-foreground")}>
                  {scopeCount[scope]}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <TaskFilters scope={query.scope} />
      <ViewTransition key={query.scope} name="vx-tasks-list" share="vx-vt-fade" enter="vx-vt-fade" default="none">
        <TaskTable
          tasks={result.items}
          total={result.total}
          page={result.page}
          pageSize={result.pageSize}
          scope={query.scope}
          filtered={!!filtered}
          showProject={!query.project}
        />
      </ViewTransition>
    </div>
  );
}
