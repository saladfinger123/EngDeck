import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getActor } from "@/server/auth";
import { listDepartments } from "@/server/services/departments";
import { listUsers, listUsersQuery } from "@/server/services/users";
import { PageHeader } from "@/components/page-header";
import { UsersManager } from "./users-manager";

export async function generateMetadata() {
  const t = await getTranslations("users");
  return { title: t("title") };
}

export default async function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const sp = await searchParams;
  const query = listUsersQuery.parse({
    q: typeof sp.q === "string" ? sp.q : undefined,
    status: typeof sp.status === "string" ? sp.status : "active",
    departmentId: typeof sp.department === "string" ? sp.department : undefined,
  });
  const [users, departments, t] = await Promise.all([listUsers(actor, query), listDepartments(), getTranslations("users")]);
  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title={t("title")} description={t("subtitle")} />
      <UsersManager users={users} departments={departments} meId={actor.user.id} status={query.status} appOrigin={process.env.APP_URL ?? ""} />
    </div>
  );
}
