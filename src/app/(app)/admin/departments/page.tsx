import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getActor } from "@/server/auth";
import { listDepartments } from "@/server/services/departments";
import { listDisciplines } from "@/server/services/disciplines";
import { PageHeader } from "@/components/page-header";
import { DepartmentsManager } from "./departments-manager";

export async function generateMetadata() {
  const t = await getTranslations("departments");
  return { title: t("title") };
}

export default async function DepartmentsPage({ searchParams }: PageProps<"/admin/departments">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const sp = await searchParams;
  const [departments, disciplines, t] = await Promise.all([
    listDepartments(),
    listDisciplines({ includeInactive: true }),
    getTranslations("departments"),
  ]);
  const tab = sp.tab === "disciplines" ? "disciplines" : "departments";
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title={t("title")} description={t("subtitle")} />
      <DepartmentsManager tab={tab} departments={departments} disciplines={disciplines} />
    </div>
  );
}
