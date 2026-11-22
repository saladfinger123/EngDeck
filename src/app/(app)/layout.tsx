import { redirect } from "next/navigation";
import { getActor } from "@/server/auth";
import { APP_SHARED_NAMESPACES, IntlScope } from "@/i18n/scope";
import { getTaskMeta } from "@/server/services/meta";
import { listProjectNav } from "@/server/services/projects";
import { listUserPickerSummary } from "@/server/services/users";
import { AppDataProvider } from "@/components/app-data";
import { AppShell } from "@/components/app-shell";
import { UnreadProvider } from "@/components/inbox/unread-provider";
import { unreadCounts } from "@/server/services/notifications";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const [meta, users, projects, unread] = await Promise.all([
    getTaskMeta(),
    listUserPickerSummary(),
    listProjectNav(actor),
    unreadCounts(actor),
  ]);
  const { user } = actor;
  return (
    <IntlScope namespaces={APP_SHARED_NAMESPACES}>
      <AppDataProvider
        value={{
          me: {
            id: user.id,
            username: user.username,
            displayName: user.displayName,
            avatarColor: user.avatarColor,
            role: user.role,
            locale: user.locale,
            theme: user.theme,
          },
          meta,
          users,
          projects,
        }}
      >
        <UnreadProvider initial={unread}>
          <AppShell>{children}</AppShell>
        </UnreadProvider>
      </AppDataProvider>
    </IntlScope>
  );
}
