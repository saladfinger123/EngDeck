import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { APP_SHARED_NAMESPACES, IntlScope } from "@/i18n/scope";
import { getActor, isAdmin } from "@/server/auth";
import { PageHeader } from "@/components/page-header";
import { GuideClient } from "./guide-client";

export async function generateMetadata() {
  const t = await getTranslations("guide");
  return { title: t("title") };
}

export default async function GuidePage() {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const t = await getTranslations("guide");
  return (
    <IntlScope namespaces={[...APP_SHARED_NAMESPACES, "guide"]}>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader title={t("title")} description={t("subtitle")} />
        <GuideClient isAdmin={isAdmin(actor)} />
      </div>
    </IntlScope>
  );
}
