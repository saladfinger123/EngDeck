import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getActor } from "@/server/auth";
import { listAllCustomFields } from "@/server/services/custom-fields";
import { listLabels } from "@/server/services/labels";
import { listConfig } from "@/server/services/task-config";
import { PageHeader } from "@/components/page-header";
import { TaskConfigManager } from "./task-config-manager";

export async function generateMetadata() {
  const t = await getTranslations("taskConfig");
  return { title: t("title") };
}

export default async function TaskConfigPage({ searchParams }: PageProps<"/admin/task-config">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const sp = await searchParams;
  const [statuses, types, priorities, customFields, labels, t] = await Promise.all([
    listConfig("statuses"),
    listConfig("types"),
    listConfig("priorities"),
    listAllCustomFields(),
    listLabels(actor, null),
    getTranslations("taskConfig"),
  ]);
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title={t("title")} description={t("subtitle")} />
      <TaskConfigManager
        tab={typeof sp.tab === "string" ? sp.tab : "statuses"}
        statuses={statuses}
        types={types}
        priorities={priorities}
        customFields={customFields}
        labels={labels}
      />
    </div>
  );
}
