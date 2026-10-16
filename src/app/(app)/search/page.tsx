import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { FileText, FolderKanban, Search } from "lucide-react";
import { getActor } from "@/server/auth";
import { globalSearch, searchQuery } from "@/server/services/search";
import { RelativeTime } from "@/components/date-label";
import { DocSpaceLabel } from "@/components/docs/doc-list-row";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";

export async function generateMetadata() {
  const t = await getTranslations("search");
  return { title: t("title") };
}

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const sp = await searchParams;
  const t = await getTranslations("search");
  const parsed = searchQuery.safeParse({ q: typeof sp.q === "string" ? sp.q : "", limit: "30" });
  if (!parsed.success) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-5 p-4 sm:p-6 lg:p-8">
        <PageHeader title={t("title")} />
        <EmptyState icon={Search} description={t("hint")} />
      </div>
    );
  }
  const { q } = parsed.data;
  const r = await globalSearch(actor, parsed.data);
  const total = r.tasks.length + r.projects.length + r.docs.length;
  const orgLabel = (await getTranslations("docs"))("orgSpace");

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader title={t("resultsFor", { q })} />
      {total === 0 && <EmptyState icon={Search} description={t("empty", { q })} />}
      {r.tasks.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">
            {t("tasks")} <span className="text-muted-foreground tabular">{r.taskTotal}</span>
          </h2>
          <ul className="divide-y rounded-xl border bg-card">
            {r.tasks.map((task) => (
              <li key={task.id}>
                <Link href={`/tasks/${task.key}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/40">
                  <span className="w-20 shrink-0 font-mono text-xs text-muted-foreground">{task.key}</span>
                  <span className="min-w-0 flex-1 truncate">{task.title}</span>
                  <StatusBadge status={task.status} className="hidden sm:inline-flex" />
                  <UserAvatar user={task.assignee} size="sm" />
                </Link>
              </li>
            ))}
          </ul>
          {r.taskTotal > r.tasks.length && (
            <Link href={`/tasks?scope=all&state=all&q=${encodeURIComponent(q)}`} className="block text-sm text-primary hover:underline">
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
                    <span className="block truncate text-sm">{d.title}</span>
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
