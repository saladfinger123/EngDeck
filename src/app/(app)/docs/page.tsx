import { ViewTransition } from "react";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { FileText, Search } from "lucide-react";
import { getActor } from "@/server/auth";
import { listDocs, listDocsQuery } from "@/server/services/docs";
import { EmptyState } from "@/components/empty-state";
import { DocListRow } from "@/components/docs/doc-list-row";
import { PageHeader } from "@/components/page-header";
import { DocLintDialogButton, DocsFilterBar, DocsViewsNav, NewDocButton } from "./docs-actions";
import { OpenTreeButton } from "./docs-shell";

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
    projectId: sp.projectId,
    docType: sp.docType,
    includeSuperseded: sp.includeSuperseded,
    limit: "50",
  });
  const query = parsed.success ? parsed.data : listDocsQuery.parse({});
  const [items, t] = await Promise.all([listDocs(actor, query), getTranslations("docs")]);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={t(`views.${query.view}`)}
        description={t("subtitle")}
        actions={
          <>
            <OpenTreeButton />
            <DocLintDialogButton />
            <NewDocButton />
          </>
        }
      />
      <div className="space-y-2.5">
        <DocsViewsNav activeView={query.view} />
        <DocsFilterBar
          initialQ={query.q ?? ""}
          initialProjectId={query.projectId}
          initialDocType={query.docType}
          initialIncludeSuperseded={Boolean(query.includeSuperseded)}
          activeView={query.view}
        />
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
            icon={query.q || query.projectId || query.docType ? Search : FileText}
            description={query.q || query.projectId || query.docType ? t("empty.search") : t(`empty.${query.view}`)}
            action={!query.q && !query.projectId && !query.docType && query.view === "recent" ? <NewDocButton /> : undefined}
          />
        )}
      </ViewTransition>
    </div>
  );
}
