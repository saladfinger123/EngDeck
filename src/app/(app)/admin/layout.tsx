import { notFound, redirect } from "next/navigation";
import { getActor, isAdmin } from "@/server/auth";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  if (!isAdmin(actor)) notFound();
  return children;
}
