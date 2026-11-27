import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Archive, FolderKanban, FolderPlus, SearchX } from "lucide-react";
import { getActor } from "@/server/auth";
import { listProjects, listProjectsQuery } from "@/server/services/projects";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { ProjectFormDialog } from "@/components/project-form-dialog";
import { UserAvatar } from "@/components/user-avatar";
import { ProjectSearch } from "./project-search";
import { cn } from "@/lib/utils";

export async function generateMetadata() {
  const t = await getTranslations("projects");
  return { title: t("title") };
}

export default async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const sp = await searchParams;
  const status = sp.status === "archived" ? "archived" : "active";
  const q = typeof sp.q === "string" ? sp.q : undefined;
  const [projects, t] = await Promise.all([
    listProjects(actor, listProjectsQuery.parse({ status, q, sort: "recent" })),
    getTranslations("projects"),
  ]);

  const newButton = (
    <ProjectFormDialog
      trigger={
        <Button>
          <FolderPlus />
          {t("new")}
        </Button>
      }
    />
  );

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title={t("title")} description={t("subtitle")} actions={newButton} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg bg-muted p-0.5">
          {(["active", "archived"] as const).map((s) => (
            <Link
              key={s}
              href={s === "active" ? "/projects" : "/projects?status=archived"}
              className={cn(
                "rounded-md px-3 py-1 text-sm transition-colors",
                status === s ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(s)}
            </Link>
          ))}
        </div>
        <ProjectSearch />
      </div>

      {projects.length === 0 ? (
        q ? (
          <EmptyState icon={SearchX} description={t("emptySearch")} />
        ) : status === "archived" ? (
          <EmptyState icon={Archive} description={t("emptyArchived")} />
        ) : (
          <EmptyState icon={FolderKanban} description={t("empty")} action={newButton} />
        )
      ) : (
        <div className="vx-stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => {
            const pct = p.stats.total ? Math.round((p.stats.done / p.stats.total) * 100) : 0;
            return (
              <Link
                key={p.id}
                href={`/projects/${p.key}`}
                className="vx-card-lift group flex flex-col rounded-xl border border-border/80 bg-card/70 p-5 hover:border-primary/35"
              >
                <div className="flex items-start gap-3">
                  <span
                    className="flex size-10 shrink-0 items-center justify-center rounded-lg text-xs font-semibold text-white"
                    style={{ backgroundColor: p.color ?? "#6366f1" }}
                  >
                    {p.key.slice(0, 3)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate font-medium">{p.name}</h3>
                      {p.status === "archived" && (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{t("archivedBadge")}</span>
                      )}
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">{p.key}</p>
                  </div>
                  <UserAvatar user={p.owner} size="sm" />
                </div>
                <p className="mt-3 line-clamp-2 min-h-10 text-sm text-muted-foreground">{p.description}</p>
                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="tabular">{t("tasksDone", { done: p.stats.done, total: p.stats.total })}</span>
                    <span className="font-medium text-foreground tabular">{pct}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full transition-[width] duration-[var(--vx-duration-enter)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none" style={{ width: `${pct}%`, backgroundColor: p.color ?? "var(--primary)" }} />
                  </div>
                  <div className="flex items-center gap-3 pt-1 text-xs text-muted-foreground">
                    <span>{t("members", { count: p.stats.members })}</span>
                    {p.stats.overdue > 0 && <span className="font-medium text-destructive">{t("overdueTasks", { count: p.stats.overdue })}</span>}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
