import { ViewTransition } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Clock, Eye, FileClock, FileText, History, Search, ShieldCheck, Sparkles, Star } from "lucide-react";
import { getActor } from "@/server/auth";
import { listDocs, listDocsQuery } from "@/server/services/docs";
import { EmptyState } from "@/components/empty-state";
import { DocListRow } from "@/components/docs/doc-list-row";
import { PageHeader } from "@/components/page-header";
import { cn } from "@/lib/utils";
import { DocLintDialogButton, DocsSearch, NewDocButton } from "./docs-actions";
import { OpenTreeButton } from "./docs-shell";

const VIEWS = [
  { view: "ai_context", icon: Sparkles, accent: "agent" as const },
  { view: "baselines", icon: ShieldCheck, accent: "default" as const },
  { view: "drafts", icon: FileClock, accent: "default" as const },
  { view: "recent", icon: History, accent: "default" as const },
  { view: "favorites", icon: Star, accent: "default" as const },
  { view: "following", icon: Eye, accent: "default" as const },
  { view: "visited", icon: Clock, accent: "default" as const },
] as const;

export async function generateMetadata() {
  const t = await getTranslations("docs");
  return { title: t("title") };
}

export default async function DocsHome({ searchParams }: PageProps<"/docs">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const sp = await searchParams;
  const parsed = listDocsQuery.safeParse({
    view: sp.view,
    q: sp.q,
    includeSuperseded: sp.includeSuperseded,
    limit: "50",
  });
  const query = parsed.success ? parsed.data : listDocsQuery.parse({});
  const [items, t] = await Promise.all([listDocs(actor, query), getTranslations("docs")]);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          <>
            <OpenTreeButton />
            <DocLintDialogButton />
            <NewDocButton />
          </>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <nav className="flex flex-wrap items-center gap-1">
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
              <v.icon className={cn("size-3.5", v.accent === "agent" && "text-agent")} />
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
          <EmptyState
            icon={query.q ? Search : FileText}
            description={query.q ? t("empty.search") : t(`empty.${query.view}`)}
            action={!query.q && query.view === "recent" ? <NewDocButton /> : undefined}
          />
        )}
      </ViewTransition>
    </div>
  );
}
