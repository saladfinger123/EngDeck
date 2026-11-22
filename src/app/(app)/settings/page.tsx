import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { APP_SHARED_NAMESPACES, IntlScope } from "@/i18n/scope";
import { getActor } from "@/server/auth";
import { getUser } from "@/server/services/users";
import { PageHeader } from "@/components/page-header";
import { SettingsForms } from "./settings-forms";

export async function generateMetadata() {
  const t = await getTranslations("settings");
  return { title: t("title") };
}

export default async function SettingsPage() {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const [user, t] = await Promise.all([getUser(actor.user.id), getTranslations("settings")]);
  return (
    <IntlScope namespaces={[...APP_SHARED_NAMESPACES, "settings", "users"]}>
      <div className="mx-auto w-full max-w-3xl space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader title={t("title")} description={t("subtitle")} />
        <SettingsForms user={user} />
      </div>
    </IntlScope>
  );
}
