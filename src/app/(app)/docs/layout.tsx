import { redirect } from "next/navigation";
import { getActor } from "@/server/auth";
import { APP_SHARED_NAMESPACES, IntlScope } from "@/i18n/scope";
import { docSpaces, listDocTree } from "@/server/services/docs";
import { DocsShell } from "./docs-shell";

const DOCS_NAMESPACES = [...APP_SHARED_NAMESPACES, "docs"] as const;

export default async function DocsLayout({ children }: LayoutProps<"/docs">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const [nodes, spaces] = await Promise.all([listDocTree(actor), docSpaces(actor)]);
  return (
    <IntlScope namespaces={DOCS_NAMESPACES}>
      <DocsShell data={{ nodes, spaces }}>{children}</DocsShell>
    </IntlScope>
  );
}
