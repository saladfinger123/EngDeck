import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getActor } from "@/server/auth";
import { listDepartments } from "@/server/services/departments";
import { PageHeader } from "@/components/page-header";
import { DepartmentsManager } from "./departments-manager";

export async function generateMetadata() {
  const t = await getTranslations("departments");
  return { title: t("title") };
}

export default async function DepartmentsPage() {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const [departments, t] = await Promise.all([listDepartments(), getTranslations("departments")]);
  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title={t("title")} description={t("subtitle")} />
      <DepartmentsManager departments={departments} />
    </div>
  );
}
