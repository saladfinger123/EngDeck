import { redirect } from "next/navigation";
import { getActor } from "@/server/auth";
import { getTaskMeta } from "@/server/services/meta";
import { listProjects } from "@/server/services/projects";
import { listUsers } from "@/server/services/users";
import { AppDataProvider } from "@/components/app-data";
import { AppShell } from "@/components/app-shell";
import { UnreadProvider } from "@/components/inbox/unread-provider";
import { unreadCounts } from "@/server/services/notifications";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const [meta, users, projects, unread] = await Promise.all([
    getTaskMeta(),
    listUsers(actor),
    listProjects(actor, { status: "active", sort: "recent" }),
    unreadCounts(actor),
  ]);
  const { user } = actor;
  return (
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
        users: users.map((u) => ({
          id: u.id,
          username: u.username,
          displayName: u.displayName,
          avatarColor: u.avatarColor,
          departmentName: u.departmentName,
        })),
        projects: projects.map((p) => ({ id: p.id, key: p.key, name: p.name, color: p.color })),
      }}
    >
      <UnreadProvider initial={unread}>
        <AppShell>{children}</AppShell>
      </UnreadProvider>
    </AppDataProvider>
  );
}
