import { ViewTransition } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Clock, Eye, FileText, History, Search, Star } from "lucide-react";
import { getActor } from "@/server/auth";
import { listDocs, listDocsQuery } from "@/server/services/docs";
import { EmptyState } from "@/components/empty-state";
import { DocListRow } from "@/components/docs/doc-list-row";
import { PageHeader } from "@/components/page-header";
import { cn } from "@/lib/utils";
import { DocsSearch, NewDocButton } from "./docs-actions";
import { OpenTreeButton } from "./docs-shell";

const VIEWS = [
  { view: "recent", icon: History },
  { view: "favorites", icon: Star },
  { view: "following", icon: Eye },
  { view: "visited", icon: Clock },
] as const;

export async function generateMetadata() {
  const t = await getTranslations("docs");
  return { title: t("title") };
}

export default async function DocsHome({ searchParams }: PageProps<"/docs">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const sp = await searchParams;
  const parsed = listDocsQuery.safeParse({ view: sp.view, q: sp.q, limit: "50" });
  const query = parsed.success ? parsed.data : listDocsQuery.parse({});
  const [items, t] = await Promise.all([listDocs(actor, query), getTranslations("docs")]);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          <>
            <OpenTreeButton />
            <NewDocButton />
          </>
        }
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav className="-mx-1 flex gap-1 overflow-x-auto px-1">
          {VIEWS.map((v) => (
            <Link
              key={v.view}
              href={v.view === "recent" ? "/docs" : `/docs?view=${v.view}`}
              aria-current={query.view === v.view ? "page" : undefined}
              className={cn(
                "relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm transition-colors",
                query.view === v.view
                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <v.icon className="size-3.5" />
              {t(`views.${v.view}`)}
            </Link>
          ))}
        </nav>
        <DocsSearch initial={query.q ?? ""} />
      </div>
      <ViewTransition key={query.view} name="vx-docs-list" share="vx-vt-fade" enter="vx-vt-fade" default="none">
        {items.length ? (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {items.map((d) => (
              <li key={d.id}>
                <DocListRow doc={d} orgLabel={t("orgSpace")} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={query.q ? Search : FileText} description={query.q ? t("empty.search") : t(`empty.${query.view}`)} action={!query.q && query.view === "recent" ? <NewDocButton /> : undefined} />
        )}
      </ViewTransition>
    </div>
  );
}
