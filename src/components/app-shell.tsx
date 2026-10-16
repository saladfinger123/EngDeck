"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import {
  Activity,
  BookOpen,
  Building2,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Mail,
  Menu,
  Plus,
  Settings,
  SlidersHorizontal,
  Users,
  Webhook,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useAppData } from "@/components/app-data";
import { GlobalSearch } from "@/components/global-search";
import { NotificationBell } from "@/components/inbox/notification-bell";
import { CountBadge, useUnread } from "@/components/inbox/unread-provider";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { LogoMark } from "@/components/logo-mark";
import { NewTaskProvider, useNewTask } from "@/components/new-task-dialog";
import { ThemeToggle } from "@/components/theme-toggle";
import { UserAvatar } from "@/components/user-avatar";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const { me } = useAppData();
  const { theme, setTheme } = useTheme();

  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
  }
  useEffect(() => {
    if (me.theme && me.theme !== theme) setTheme(me.theme);
    // Only sync the profile theme on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <NewTaskProvider>
      <div className="flex min-h-svh">
        <aside className="vx-atmosphere sticky top-0 hidden h-svh w-60 shrink-0 border-r border-sidebar-border bg-sidebar lg:block">
          <div className="vx-atmosphere-layer opacity-70" aria-hidden />
          <div className="relative z-10 h-full">
            <SidebarContent />
          </div>
        </aside>
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="vx-atmosphere w-64 border-sidebar-border bg-sidebar p-0">
            <div className="vx-atmosphere-layer opacity-70" aria-hidden />
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <div className="relative z-10 h-full">
              <SidebarContent />
            </div>
          </SheetContent>
        </Sheet>
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar onOpenMenu={() => setMobileOpen(true)} />
          <main key={pathname} className="vx-enter min-w-0 flex-1">
            {children}
          </main>
        </div>
      </div>
    </NewTaskProvider>
  );
}

function NavLink({ href, icon: Icon, label, exact, badge }: { href: string; icon: typeof Users; label: string; exact?: boolean; badge?: number }) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors",
        active
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
      )}
    >
      {active && (
        <span
          aria-hidden
          className="vx-ribbon absolute inset-y-1.5 left-0 w-0.5 rounded-full"
        />
      )}
      <Icon className={cn("size-4", active ? "text-course" : "opacity-70")} />
      <span className="truncate">{label}</span>
      {!!badge && <CountBadge count={badge} className="ml-auto" />}
    </Link>
  );
}

function SidebarContent() {
  const t = useTranslations();
  const { me, projects } = useAppData();
  const pathname = usePathname();
  const { counts } = useUnread();
  const isAdmin = me.role === "super_admin";
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center px-4">
        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <LogoMark />
          <span className="font-heading text-[0.95rem] tracking-[-0.02em]">{t("common.appName")}</span>
        </Link>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <nav className="space-y-6 px-3 pt-2 pb-4">
          <div className="space-y-0.5">
            <NavLink href="/" exact icon={LayoutDashboard} label={t("nav.dashboard")} />
            <NavLink href="/tasks" icon={ListChecks} label={t("nav.tasks")} />
            <NavLink href="/projects" icon={FolderKanban} label={t("nav.projects")} exact />
            <NavLink href="/docs" icon={BookOpen} label={t("nav.docs")} />
            <NavLink href="/activity" icon={Activity} label={t("nav.activity")} />
            <NavLink href="/inbox" icon={Mail} label={t("nav.inbox")} badge={counts.messages} />
          </div>
          <div className="space-y-1">
            <p className="px-2.5 text-[0.65rem] font-medium tracking-[0.06em] text-muted-foreground uppercase">{t("nav.recentProjects")}</p>
            {projects.length === 0 ? (
              <p className="px-2.5 py-1 text-xs text-muted-foreground/70">{t("nav.noProjects")}</p>
            ) : (
              <div className="space-y-0.5">
                {projects.slice(0, 8).map((p) => {
                  const href = `/projects/${p.key}`;
                  const active = pathname === href || pathname.startsWith(`${href}/`);
                  return (
                    <Link
                      key={p.id}
                      href={href}
                      className={cn(
                        "relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors",
                        active
                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                          : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60",
                      )}
                    >
                      {active && <span aria-hidden className="vx-ribbon absolute inset-y-1.5 left-0 w-0.5 rounded-full" />}
                      <span
                        className="size-2 shrink-0 rounded-[3px] ring-1 ring-black/10 dark:ring-white/15"
                        style={{ backgroundColor: p.color ?? "var(--primary)" }}
                      />
                      <span className="truncate">{p.name}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
          {isAdmin && (
            <div className="space-y-1">
              <p className="px-2.5 text-[0.65rem] font-medium tracking-[0.06em] text-muted-foreground uppercase">{t("nav.admin")}</p>
              <div className="space-y-0.5">
                <NavLink href="/admin/users" icon={Users} label={t("nav.users")} />
                <NavLink href="/admin/departments" icon={Building2} label={t("nav.departments")} />
                <NavLink href="/admin/task-config" icon={SlidersHorizontal} label={t("nav.taskConfig")} />
                <NavLink href="/admin/webhooks" icon={Webhook} label={t("nav.webhooks")} />
              </div>
            </div>
          )}
        </nav>
      </ScrollArea>
      <div className="space-y-0.5 border-t border-sidebar-border p-3">
        <NavLink href="/api-keys" icon={KeyRound} label={t("nav.apiKeys")} />
        <NavLink href="/settings" icon={Settings} label={t("nav.settings")} />
      </div>
    </div>
  );
}

function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const t = useTranslations("topbar");
  const openNewTask = useNewTask();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur-md sm:px-5">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMenu} aria-label={t("openMenu")}>
        <Menu />
      </Button>
      <GlobalSearch />
      <div className="ml-auto flex items-center gap-1">
        <Button size="sm" className="h-8 gap-1.5" onClick={() => openNewTask()}>
          <Plus />
          <span className="hidden sm:inline">{t("newTask")}</span>
        </Button>
        <NotificationBell />
        <LocaleSwitcher signedIn />
        <ThemeToggle signedIn />
        <UserMenu />
      </div>
    </header>
  );
}

function UserMenu() {
  const t = useTranslations("topbar");
  const { me } = useAppData();
  const router = useRouter();
  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
    router.refresh();
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label={me.displayName}>
          <UserAvatar user={me} size="md" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex items-center gap-2.5 py-2">
          <UserAvatar user={me} size="md" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{me.displayName}</p>
            <p className="truncate text-xs font-normal text-muted-foreground">
              @{me.username} · {me.role === "super_admin" ? t("superAdmin") : t("employee")}
            </p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings />
            {t("profile")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={logout} variant="destructive">
          <LogOut />
          {t("logout")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
