import { redirect } from "next/navigation";
import { getActor } from "@/server/auth";
import { docSpaces, listDocTree } from "@/server/services/docs";
import { DocsShell } from "./docs-shell";

export default async function DocsLayout({ children }: LayoutProps<"/docs">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const [nodes, spaces] = await Promise.all([listDocTree(actor), docSpaces(actor)]);
  return <DocsShell data={{ nodes, spaces }}>{children}</DocsShell>;
}
