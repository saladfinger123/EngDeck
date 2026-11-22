import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { APP_SHARED_NAMESPACES, IntlScope } from "@/i18n/scope";
import { getActor, isAdmin } from "@/server/auth";
import { listApiKeys } from "@/server/services/api-keys";
import { listUsers } from "@/server/services/users";
import { ApiKeysManager } from "./api-keys-manager";

export async function generateMetadata() {
  const t = await getTranslations("apiKeys");
  return { title: t("title") };
}

async function publicOrigin() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:4317";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

export default async function ApiKeysPage({ searchParams }: PageProps<"/api-keys">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const admin = isAdmin(actor);
  const all = admin && (await searchParams).scope === "all";
  const [keys, users, origin] = await Promise.all([
    listApiKeys(actor, { all }),
    admin ? listUsers(actor) : Promise.resolve([]),
    publicOrigin(),
  ]);
  return (
    <IntlScope namespaces={[...APP_SHARED_NAMESPACES, "apiKeys", "mcp"]}>
      <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
        <ApiKeysManager
          keys={keys}
          users={users.map((u) => ({ id: u.id, username: u.username, displayName: u.displayName, avatarColor: u.avatarColor }))}
          isAdmin={admin}
          showAll={all}
          me={{ id: actor.user.id, username: actor.user.username, displayName: actor.user.displayName, avatarColor: actor.user.avatarColor }}
          origin={origin}
        />
      </div>
    </IntlScope>
  );
}
