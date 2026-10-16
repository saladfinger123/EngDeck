import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getActor } from "@/server/auth";
import { activityFeed, feedQuery } from "@/server/services/activity";
import { listProjects } from "@/server/services/projects";
import { PageHeader } from "@/components/page-header";
import { FeedFilters, FeedList } from "./feed";

export async function generateMetadata() {
  const t = await getTranslations("feed");
  return { title: t("title") };
}

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const sp = await searchParams;
  const raw = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const parsed = feedQuery.safeParse({ project: raw.project, kind: raw.kind, mine: raw.mine });
  const query = parsed.success ? parsed.data : feedQuery.parse({});
  const [items, projects, t] = await Promise.all([
    activityFeed(actor, query),
    listProjects(actor, { status: "all", sort: "name" }),
    getTranslations("feed"),
  ]);
  const qs = new URLSearchParams();
  if (query.project) qs.set("project", String(query.project));
  if (query.kind !== "all") qs.set("kind", query.kind);
  if (query.mine) qs.set("mine", "true");

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title={t("title")} description={t("subtitle")} />
      <FeedFilters projects={projects.map((p) => ({ id: p.id, key: p.key, name: p.name, color: p.color }))} />
      <FeedList key={qs.toString()} initial={items} query={qs.toString()} pageSize={query.limit} />
    </div>
  );
}
