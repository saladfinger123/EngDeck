import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getActor } from "@/server/auth";
import { listConversations } from "@/server/services/messages";
import { listNotifications, listNotificationsQuery } from "@/server/services/notifications";
import { PageHeader } from "@/components/page-header";
import { InboxTabs } from "./inbox-tabs";

export async function generateMetadata() {
  const t = await getTranslations("inbox");
  return { title: t("title") };
}

export default async function InboxPage({ searchParams }: PageProps<"/inbox">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const sp = await searchParams;
  const [notifications, conversations, t] = await Promise.all([
    listNotifications(actor, listNotificationsQuery.parse({ limit: "30" })),
    listConversations(actor),
    getTranslations("inbox"),
  ]);
  const withUser = typeof sp.with === "string" && /^\d+$/.test(sp.with) ? Number(sp.with) : null;
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title={t("title")} description={t("subtitle")} />
      <InboxTabs
        initialTab={sp.tab === "messages" || withUser ? "messages" : "notifications"}
        notifications={notifications}
        conversations={conversations}
        withUser={withUser}
      />
    </div>
  );
}
