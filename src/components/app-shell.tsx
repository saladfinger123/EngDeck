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
  PanelLeftClose,
  PanelLeftOpen,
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
import { RefreshButton } from "@/components/refresh-button";
import { NewTaskProvider, useNewTask } from "@/components/new-task-dialog";
import { ThemeToggle } from "@/components/theme-toggle";
import { UserAvatar } from "@/components/user-avatar";
import { api } from "@/lib/api-client";
import { clearUserDocDrafts } from "@/lib/doc-draft";
import { cn } from "@/lib/utils";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const pathname = usePathname();
  const tc = useTranslations("common");
  const { me } = useAppData();
  const { theme, setTheme } = useTheme();

  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
  }
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const stored =
          window.localStorage.getItem(`engdeck:sidebar-collapsed:${me.id}`) ??
          window.localStorage.getItem(`vertex:sidebar-collapsed:${me.id}`);
        setSidebarCollapsed(stored === "true");
      } catch {
        // The sidebar remains usable when browser storage is unavailable.
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [me.id]);

  function toggleSidebar() {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try {
      window.localStorage.setItem(`engdeck:sidebar-collapsed:${me.id}`, String(next));
    } catch {
      // Keep the current interaction working even without persistence.
    }
  }

  useEffect(() => {
    if (me.theme && me.theme !== theme) setTheme(me.theme);
    // Only sync the profile theme on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <NewTaskProvider>
      <div className="flex min-h-svh">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
        >
          {tc("skipToContent")}
        </a>
        <aside
          style={{ viewTransitionName: "vx-sidebar" }}
          className={cn("sticky top-0 hidden h-svh shrink-0 overflow-hidden border-e border-sidebar-border bg-sidebar transition-[width] duration-[var(--vx-duration-enter)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none lg:block", sidebarCollapsed ? "w-[68px]" : "w-64")}
        >
          <div className="h-full">
            <SidebarContent collapsed={sidebarCollapsed} onToggleCollapse={toggleSidebar} />
          </div>
        </aside>
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="w-64 border-sidebar-border bg-sidebar p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <div className="h-full">
              <SidebarContent />
            </div>
          </SheetContent>
        </Sheet>
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar onOpenMenu={() => setMobileOpen(true)} />
          <main id="main-content" className="@container min-w-0 flex-1 bg-card">
            {children}
          </main>
        </div>
      </div>
    </NewTaskProvider>
  );
}

function NavLink({ href, icon: Icon, label, exact, badge, collapsed = false }: { href: string; icon: typeof Users; label: string; exact?: boolean; badge?: number; collapsed?: boolean }) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? (badge ? `${label} ${badge}` : label) : undefined}
      title={collapsed ? label : undefined}
      className={cn(
        "relative flex min-h-9 min-w-0 items-center rounded-md py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        collapsed ? "justify-center px-1" : "gap-2.5 px-2.5",
        active
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
      )}
    >
      <Icon aria-hidden className={cn("size-4 shrink-0", active ? "text-primary" : "opacity-70")} />
      {!collapsed && <span className="min-w-0 truncate">{label}</span>}
      {!!badge && (collapsed
        ? <span aria-hidden className="absolute end-1 top-1 size-1.5 rounded-full bg-primary" />
        : <CountBadge count={badge} className="ms-auto shrink-0" />)}
    </Link>
  );
}

function SidebarContent({ collapsed = false, onToggleCollapse }: { collapsed?: boolean; onToggleCollapse?: () => void }) {
  const t = useTranslations();
  const { me, projects } = useAppData();
  const pathname = usePathname();
  const { counts } = useUnread();
  const isAdmin = me.role === "super_admin";
  const toggleLabel = collapsed ? t("nav.expandSidebar") : t("nav.collapseSidebar");
  const toggle = onToggleCollapse && (
    <Button variant="ghost" size="icon" className="size-9 shrink-0 text-muted-foreground hover:text-foreground" onClick={onToggleCollapse} aria-label={toggleLabel} title={toggleLabel}>
      {collapsed ? <PanelLeftOpen aria-hidden className="size-4" /> : <PanelLeftClose aria-hidden className="size-4" />}
    </Button>
  );
  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className={cn("flex min-h-14 shrink-0 items-center", collapsed ? "justify-center px-2" : "justify-between gap-1 px-3")}>
        <Link href="/" aria-label={collapsed ? t("common.appName") : undefined} title={collapsed ? t("common.appName") : undefined} className="flex min-w-0 items-center gap-2.5 rounded-md font-semibold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <LogoMark />
          {!collapsed && <span className="min-w-0 truncate font-heading text-[0.95rem] tracking-[-0.02em]">{t("common.appName")}</span>}
        </Link>
        {!collapsed && toggle}
      </div>
      {collapsed && <div className="flex justify-center pb-2">{toggle}</div>}
      <ScrollArea className="min-h-0 min-w-0 flex-1">
        <nav aria-label={t("nav.navigation")} className={cn("min-w-0 space-y-5 pt-2 pb-4", collapsed ? "px-2" : "px-3")}>
          <div className="space-y-0.5">
            <NavLink href="/" exact icon={LayoutDashboard} label={t("nav.dashboard")} collapsed={collapsed} />
            <NavLink href="/tasks" icon={ListChecks} label={t("nav.tasks")} collapsed={collapsed} />
            <NavLink href="/projects" icon={FolderKanban} label={t("nav.projects")} exact collapsed={collapsed} />
            <NavLink href="/docs" icon={BookOpen} label={t("nav.docs")} collapsed={collapsed} />
            <NavLink href="/activity" icon={Activity} label={t("nav.activity")} collapsed={collapsed} />
            <NavLink href="/inbox" icon={Mail} label={t("nav.inbox")} badge={counts.messages} collapsed={collapsed} />
          </div>
          <div className="min-w-0 space-y-1">
            {collapsed ? <div className="mx-2 border-t border-sidebar-border" aria-hidden /> : <p className="px-2.5 text-[0.65rem] font-medium tracking-[0.06em] text-muted-foreground uppercase">{t("nav.recentProjects")}</p>}
            {projects.length === 0 ? (
              !collapsed && <p className="px-2.5 py-1 text-xs text-muted-foreground/70">{t("nav.noProjects")}</p>
            ) : (
              <div className="min-w-0 space-y-0.5">
                {projects.slice(0, 8).map((p) => {
                  const href = `/projects/${p.key}`;
                  const active = pathname === href || pathname.startsWith(`${href}/`);
                  return (
                    <Link
                      key={p.id}
                      href={href}
                      aria-current={active ? "page" : undefined}
                      aria-label={collapsed ? p.name : undefined}
                      title={p.name}
                      className={cn(
                        "relative flex min-h-9 w-full min-w-0 items-center overflow-hidden rounded-md text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        collapsed ? "justify-center px-1" : "gap-2.5 px-2.5 py-1.5",
                        active
                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                          : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                      )}
                    >
                      {collapsed ? (
                        <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-sidebar-accent/50 text-[0.6rem] font-semibold tracking-tight" style={{ borderColor: p.color ?? "var(--primary)" }}>{p.key.slice(0, 2).toUpperCase()}</span>
                      ) : (
                        <>
                          <span aria-hidden className="size-2 shrink-0 rounded-[3px] ring-1 ring-black/10 dark:ring-white/15" style={{ backgroundColor: p.color ?? "var(--primary)" }} />
                          <span className="min-w-0 line-clamp-2 break-words leading-4">{p.name}</span>
                        </>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
          {isAdmin && (
            <div className="space-y-1">
              {collapsed ? <div className="mx-2 border-t border-sidebar-border" aria-hidden /> : <p className="px-2.5 text-[0.65rem] font-medium tracking-[0.06em] text-muted-foreground uppercase">{t("nav.admin")}</p>}
              <div className="space-y-0.5">
                <NavLink href="/admin/users" icon={Users} label={t("nav.users")} collapsed={collapsed} />
                <NavLink href="/admin/departments" icon={Building2} label={t("nav.departments")} collapsed={collapsed} />
                <NavLink href="/admin/task-config" icon={SlidersHorizontal} label={t("nav.taskConfig")} collapsed={collapsed} />
                <NavLink href="/admin/webhooks" icon={Webhook} label={t("nav.webhooks")} collapsed={collapsed} />
              </div>
            </div>
          )}
        </nav>
      </ScrollArea>
      <div className={cn("space-y-0.5 border-t border-sidebar-border", collapsed ? "p-2" : "p-3")}>
        <NavLink href="/api-keys" icon={KeyRound} label={t("nav.apiKeys")} collapsed={collapsed} />
        <NavLink href="/settings" icon={Settings} label={t("nav.settings")} collapsed={collapsed} />
      </div>
    </div>
  );
}

function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const t = useTranslations("topbar");
  const pathname = usePathname();
  const { projects } = useAppData();
  const openNewTask = useNewTask();
  const projectMatch = pathname.match(/^\/projects\/([^/]+)/);
  const currentProjectKey = projectMatch ? decodeURIComponent(projectMatch[1]).toUpperCase() : null;
  const currentProject = currentProjectKey ? projects.find((p) => p.key.toUpperCase() === currentProjectKey) : undefined;
  return (
    <header style={{ viewTransitionName: "vx-topbar" }} className="sticky top-0 z-30 flex min-h-14 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur-md sm:px-5">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMenu} aria-label={t("openMenu")}>
        <Menu />
      </Button>
      <GlobalSearch />
      <div className="ms-auto flex items-center gap-1">
        <RefreshButton />
        <Button size="sm" className="min-h-8 gap-1.5" onClick={() => openNewTask(currentProject ? { projectId: currentProject.id } : undefined)}>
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
    try {
      clearUserDocDrafts(window.sessionStorage, me.id);
    } catch {
      // Storage may be unavailable; signing out must still continue.
    }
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
