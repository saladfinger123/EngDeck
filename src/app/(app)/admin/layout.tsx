import { notFound, redirect } from "next/navigation";
import { getActor, isAdmin } from "@/server/auth";
import { APP_SHARED_NAMESPACES, IntlScope } from "@/i18n/scope";

const ADMIN_NAMESPACES = [
  ...APP_SHARED_NAMESPACES,
  "webhooks",
  "userImport",
  "taskConfig",
  "kind",
  "users",
  "departments",
] as const;

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  if (!isAdmin(actor)) notFound();
  return <IntlScope namespaces={ADMIN_NAMESPACES}>{children}</IntlScope>;
}
