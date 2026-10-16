import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getActor } from "@/server/auth";
import { listProjects } from "@/server/services/projects";
import { listWebhooks } from "@/server/services/webhooks";
import { WebhooksManager } from "./webhooks-manager";

export async function generateMetadata() {
  const t = await getTranslations("webhooks");
  return { title: t("title") };
}

export default async function WebhooksPage() {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const [hooks, projects] = await Promise.all([listWebhooks(actor), listProjects(actor, { status: "all", sort: "name" })]);
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      <WebhooksManager hooks={hooks} projects={projects.map((p) => ({ id: p.id, key: p.key, name: p.name, color: p.color }))} />
    </div>
  );
}
