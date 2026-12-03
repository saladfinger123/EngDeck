import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { FileText, FolderKanban, Search, X } from "lucide-react";
import { getActor } from "@/server/auth";
import { getTaskMeta } from "@/server/services/meta";
import { globalSearch, searchQuery } from "@/server/services/search";
import { RelativeTime } from "@/components/date-label";
import { DocDisciplineBadge, DocNoBadge, DocStatusBadge } from "@/components/docs/doc-badges";
import { DocSpaceLabel } from "@/components/docs/doc-list-row";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/task-badges";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { DOC_STATUSES, formatDisciplineLabel, selectableDisciplines } from "@/lib/doc-engineering";

export async function generateMetadata() {
  const t = await getTranslations("search");
  return { title: t("title") };
}

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const sp = await searchParams;
  const pick = (v: string | string[] | undefined) => (typeof v === "string" ? v : Array.isArray(v) ? v[0] : "");
  const [t, td, tc, locale, meta] = await Promise.all([
    getTranslations("search"),
    getTranslations("docs"),
    getTranslations("common"),
    getLocale(),
    getTaskMeta(),
  ]);
  const parsed = searchQuery.safeParse({
    q: pick(sp.q),
    project: pick(sp.project),
    discipline: pick(sp.discipline),
    docStatus: pick(sp.docStatus),
    docNo: pick(sp.docNo),
    limit: "30",
  });
  if (!parsed.success) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-5 p-4 sm:p-6 lg:p-8">
        <PageHeader title={t("title")} />
        <EmptyState icon={Search} description={t("hint")} />
      </div>
    );
  }
  const { q, project, discipline, docStatus, docNo } = parsed.data;
  const r = await globalSearch(actor, parsed.data);
  const total = r.tasks.length + r.projects.length + r.docs.length;
  const orgLabel = td("orgSpace");
  const hasFilters = Boolean(discipline || docStatus || docNo);
  const disciplines = selectableDisciplines(meta.disciplines, discipline);
  const moreTasksParams = new URLSearchParams({ scope: "all", state: "all", q });
  if (discipline) moreTasksParams.set("discipline", discipline);
  if (project) moreTasksParams.set("project", project);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader title={t("resultsFor", { q })} />
      <form method="GET" action="/search" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2.5">
        <input type="hidden" name="q" value={q} />
        {project && <input type="hidden" name="project" value={project} />}
        <select
          name="discipline"
          aria-label={td("engineering.fields.discipline")}
          defaultValue={discipline ?? ""}
          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus-visible:border-ring dark:bg-input/30"
        >
          <option value="">{t("allDisciplines")}</option>
          {disciplines.map((d) => (
            <option key={d.code} value={d.code}>
              {formatDisciplineLabel(d, locale)}
            </option>
          ))}
        </select>
        <select
          name="docStatus"
          aria-label={td("engineering.fields.docStatus")}
          defaultValue={docStatus ?? ""}
          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus-visible:border-ring dark:bg-input/30"
        >
          <option value="">{t("allDocStatuses")}</option>
          {DOC_STATUSES.map((st) => (
            <option key={st} value={st}>
              {td(`engineering.docStatus.${st}`)}
            </option>
          ))}
        </select>
        <input
          type="search"
          name="docNo"
          aria-label={td("engineering.fields.docNo")}
          defaultValue={docNo ?? ""}
          placeholder={t("docNoPlaceholder")}
          maxLength={80}
          className="h-8 w-36 rounded-md border border-input bg-background px-2.5 font-mono text-xs text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring dark:bg-input/30"
        />
        <Button type="submit" size="sm" variant="secondary" className="h-8 text-xs">
          {t("applyFilters")}
        </Button>
        {hasFilters && (
          <Button asChild size="sm" variant="ghost" className="h-8 text-xs text-muted-foreground">
            <Link href={`/search?q=${encodeURIComponent(q)}${project ? `&project=${encodeURIComponent(project)}` : ""}`}>
              <X className="size-3.5" />
              {tc("clearFilters")}
            </Link>
          </Button>
        )}
      </form>
      {total === 0 && <EmptyState icon={Search} description={hasFilters ? t("filteredHint") : t("empty", { q })} />}
      {r.tasks.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">
            {t("tasks")} <span className="text-muted-foreground tabular">{r.taskTotal}</span>
          </h2>
          <ul className="divide-y rounded-xl border bg-card">
            {r.tasks.map((task) => (
              <li key={task.id}>
                <Link href={`/tasks/${task.key}`} className="block px-4 py-2.5 text-sm hover:bg-muted/40">
                  <div className="flex items-center gap-3">
                    <span className="w-20 shrink-0 font-mono text-xs text-muted-foreground">{task.key}</span>
                    <span className="min-w-0 flex-1 truncate">{task.title}</span>
                    {task.discipline && <DocDisciplineBadge discipline={task.discipline} className="hidden sm:inline-flex" />}
                    <StatusBadge status={task.status} className="hidden sm:inline-flex" />
                    <UserAvatar user={task.assignee} size="sm" />
                  </div>
                  {task.matchedFollowUp && (
                    <div className="mt-1.5 flex items-baseline gap-2 text-xs text-muted-foreground sm:pl-23">
                      <span className="shrink-0 rounded border border-primary/25 bg-primary/8 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                        {t("matchedFollowUp")}
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-medium text-foreground/85">{task.matchedFollowUp.summary}</span>
                        {task.matchedFollowUp.excerpt && (
                          <span className="ml-1.5 text-muted-foreground">— {task.matchedFollowUp.excerpt}</span>
                        )}
                      </span>
                    </div>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          {r.taskTotal > r.tasks.length && (
            <Link href={`/tasks?${moreTasksParams}`} className="block text-sm text-primary hover:underline">
              {t("moreTasks", { count: r.taskTotal })}
            </Link>
          )}
        </section>
      )}
      {r.projects.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">{t("projects")}</h2>
          <ul className="divide-y rounded-xl border bg-card">
            {r.projects.map((p) => (
              <li key={p.id}>
                <Link href={`/projects/${p.key}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/40">
                  <FolderKanban className="size-4" style={{ color: p.color ?? undefined }} />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{p.key}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {r.docs.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">{t("docs")}</h2>
          <ul className="divide-y rounded-xl border bg-card">
            {r.docs.map((d) => (
              <li key={d.id}>
                <Link href={`/docs/${d.id}`} className="flex gap-3 px-4 py-2.5 hover:bg-muted/40">
                  <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <DocNoBadge docNo={d.docNo} />
                      <span className="min-w-0 truncate text-sm">{d.title}</span>
                      <DocDisciplineBadge discipline={d.discipline} />
                      {d.docStatus && <DocStatusBadge status={d.docStatus} />}
                    </span>
                    {d.excerpt && <span className="line-clamp-1 block text-xs text-muted-foreground">{d.excerpt}</span>}
                    <span className="mt-0.5 flex gap-3 text-xs text-muted-foreground">
                      <DocSpaceLabel doc={d} orgLabel={orgLabel} />
                      <RelativeTime date={d.updatedAt} />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
