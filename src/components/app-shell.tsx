"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import {
  Activity,
  BookOpen,
  Building2,
  ChevronRight,
  CircleHelp,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Mail,
  Menu,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Shield,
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
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAppData, type PickerProject } from "@/components/app-data";
import { ProjectAppearancePicker, ProjectBadge } from "@/components/project-badge";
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
import { PROJECT_COLORS } from "@/lib/labels";
import { normalizeProjectIcon, type ProjectIconKey } from "@/lib/project-appearance";
import {
  isAdminRoute,
  isDocsRoute,
  isEditableTarget,
  resolveEffectiveSidebarCollapsed,
} from "@/lib/nav-state";
import { cn } from "@/lib/utils";

const SIDEBAR_PROJECTS_LIMIT = 6;

const ACTIVE_PILL =
  "bg-sidebar-accent font-semibold text-sidebar-accent-foreground ring-1 ring-inset ring-primary/20";
const INACTIVE_PILL =
  "text-sidebar-foreground/85 hover:bg-sidebar-hover hover:text-foreground";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userPrefCollapsed, setUserPrefCollapsed] = useState(false);
  const [docsOverrideExpanded, setDocsOverrideExpanded] = useState(false);
  const [isMac, setIsMac] = useState(false);
  const pathname = usePathname();
  const tc = useTranslations("common");
  const { me } = useAppData();
  const { theme, setTheme } = useTheme();

  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
    if (!isDocsRoute(pathname) && docsOverrideExpanded) {
      setDocsOverrideExpanded(false);
    }
  }

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (/Mac|iPod|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)) {
        setIsMac(true);
      }
      try {
        const stored =
          window.localStorage.getItem(`engdeck:sidebar-collapsed:${me.id}`) ??
          window.localStorage.getItem(`vertex:sidebar-collapsed:${me.id}`);
        setUserPrefCollapsed(stored === "true");
      } catch {
        // The sidebar remains usable when browser storage is unavailable.
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [me.id]);

  const effectiveCollapsed = resolveEffectiveSidebarCollapsed({
    pathname,
    userPrefCollapsed,
    docsOverrideExpanded,
  });

  const toggleSidebar = useCallback(() => {
    if (isDocsRoute(pathname)) {
      setDocsOverrideExpanded((prev) => !prev);
      return;
    }
    setUserPrefCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(`engdeck:sidebar-collapsed:${me.id}`, String(next));
      } catch {
        // Keep the current interaction working even without persistence.
      }
      return next;
    });
  }, [me.id, pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key !== "\\") return;
      if (isEditableTarget(e.target as HTMLElement | null)) return;
      if (!window.matchMedia("(min-width: 1024px)").matches) return;
      e.preventDefault();
      toggleSidebar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);

  useEffect(() => {
    if (me.theme && me.theme !== theme) setTheme(me.theme);
    // Only sync the profile theme on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shortcutLabel = isMac ? "⌘\\" : "Ctrl+\\";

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
          className={cn(
            "sticky top-0 hidden h-svh shrink-0 overflow-hidden border-e border-sidebar-border bg-sidebar transition-[width] duration-[var(--vx-duration-enter)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none lg:block",
            effectiveCollapsed ? "w-[56px]" : "w-60",
          )}
        >
          <div className="h-full">
            <SidebarContent collapsed={effectiveCollapsed} />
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
          <TopBar
            onOpenMenu={() => setMobileOpen(true)}
            sidebarCollapsed={effectiveCollapsed}
            onToggleSidebar={toggleSidebar}
            shortcutLabel={shortcutLabel}
          />
          <main id="main-content" className="@container min-w-0 flex-1 bg-card">
            {children}
          </main>
        </div>
      </div>
    </NewTaskProvider>
  );
}

function RailTooltip({
  enabled,
  label,
  badge,
  shortcut,
  children,
}: {
  enabled: boolean;
  label: string;
  badge?: number;
  shortcut?: string;
  children: React.ReactElement;
}) {
  if (!enabled) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8} className="flex items-center gap-2">
        <span>{label}</span>
        {!!badge && <span className="font-mono text-[10px] opacity-80">({badge})</span>}
        {shortcut && (
          <kbd className="rounded bg-background/20 px-1 py-0.5 font-mono text-[10px]">
            {shortcut}
          </kbd>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function NavLink({
  href,
  icon: Icon,
  label,
  exact,
  badge,
  collapsed = false,
  compact = false,
  accent = "default",
  activeOverride,
}: {
  href: string;
  icon: typeof Users;
  label: string;
  exact?: boolean;
  badge?: number;
  collapsed?: boolean;
  compact?: boolean;
  accent?: "default" | "agent";
  activeOverride?: boolean;
}) {
  const pathname = usePathname();
  const active =
    activeOverride ?? (exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  return (
    <RailTooltip enabled={collapsed} label={label} badge={badge}>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        aria-label={collapsed ? (badge ? `${label} ${badge}` : label) : undefined}
        className={cn(
          "group relative flex min-w-0 items-center rounded-md text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          compact ? "min-h-8 py-1" : "min-h-9 py-1.5",
          collapsed ? "justify-center px-1" : "gap-2.5 px-2.5",
          active ? ACTIVE_PILL : INACTIVE_PILL,
        )}
      >
        <Icon
          aria-hidden
          className={cn(
            "size-4 shrink-0 transition-opacity",
            accent === "agent"
              ? "text-agent"
              : active
                ? "text-primary"
                : "opacity-70 group-hover:opacity-100",
          )}
        />
        {!collapsed && <span className="min-w-0 truncate">{label}</span>}
        {!!badge &&
          (collapsed ? (
            <span aria-hidden className="absolute end-1 top-1 size-1.5 rounded-full bg-primary" />
          ) : (
            <CountBadge count={badge} className="ms-auto shrink-0" />
          ))}
      </Link>
    </RailTooltip>
  );
}

function SidebarContent({ collapsed = false }: { collapsed?: boolean }) {
  const t = useTranslations();
  const { me, projects } = useAppData();
  const pathname = usePathname();
  const { counts } = useUnread();
  const isAdmin = me.role === "super_admin";

  const [projectsOpen, setProjectsOpen] = useState(true);
  const [adminOpen, setAdminOpen] = useState(() => isAdminRoute(pathname));
  const [showAllProjects, setShowAllProjects] = useState(false);

  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    const enteringAdmin = !isAdminRoute(lastPath) && isAdminRoute(pathname);
    setLastPath(pathname);
    if (enteringAdmin) setAdminOpen(true);
  }

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const raw = window.localStorage.getItem(`engdeck:sidebar-sections:${me.id}`);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { projectsOpen?: boolean; adminOpen?: boolean };
        if (typeof parsed.projectsOpen === "boolean") setProjectsOpen(parsed.projectsOpen);
        if (typeof parsed.adminOpen === "boolean" && !isAdminRoute(pathname)) {
          setAdminOpen(parsed.adminOpen);
        }
      } catch {
        // Keep defaults when storage is unavailable or malformed.
      }
    });
    return () => window.cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.id]);

  function persistSections(next: { projectsOpen: boolean; adminOpen: boolean }) {
    try {
      window.localStorage.setItem(`engdeck:sidebar-sections:${me.id}`, JSON.stringify(next));
    } catch {
      // Ignore storage errors.
    }
  }

  function toggleProjects() {
    const next = !projectsOpen;
    setProjectsOpen(next);
    persistSections({ projectsOpen: next, adminOpen });
  }

  function toggleAdmin() {
    const next = !adminOpen;
    setAdminOpen(next);
    persistSections({ projectsOpen, adminOpen: next });
  }

  const visibleProjects =
    collapsed || !showAllProjects ? projects.slice(0, SIDEBAR_PROJECTS_LIMIT) : projects;
  const hiddenProjectsCount = Math.max(0, projects.length - SIDEBAR_PROJECTS_LIMIT);
  const onAdminPage = isAdminRoute(pathname);

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div
        className={cn(
          "flex h-14 shrink-0 items-center border-b border-sidebar-border",
          collapsed ? "justify-center px-2" : "justify-between gap-1 px-3",
        )}
      >
        <RailTooltip enabled={collapsed} label={t("common.appName")}>
          <Link
            href="/"
            aria-label={collapsed ? t("common.appName") : undefined}
            className="flex min-w-0 items-center gap-2.5 rounded-md font-semibold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LogoMark />
            {!collapsed && (
              <span className="min-w-0 truncate font-heading text-[0.95rem] tracking-[-0.02em]">
                {t("common.appName")}
              </span>
            )}
          </Link>
        </RailTooltip>

      </div>

      <div className="vx-scroll-shadows min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-width:thin] [scrollbar-gutter:stable]">
        <nav
          aria-label={t("nav.navigation")}
          className={cn("min-w-0 space-y-4 pt-3 pb-4", collapsed ? "px-1.5" : "px-2.5")}
        >
          <div className="space-y-0.5">
            <NavLink href="/" exact icon={LayoutDashboard} label={t("nav.dashboard")} collapsed={collapsed} />
            <NavLink href="/tasks" icon={ListChecks} label={t("nav.tasks")} collapsed={collapsed} />
            <NavLink href="/projects" icon={FolderKanban} label={t("nav.projects")} exact collapsed={collapsed} />
            <NavLink href="/docs" icon={BookOpen} label={t("nav.docs")} collapsed={collapsed} />
            <NavLink href="/activity" icon={Activity} label={t("nav.activity")} collapsed={collapsed} />
            <NavLink
              href="/inbox"
              icon={Mail}
              label={t("nav.inbox")}
              badge={counts.messages}
              collapsed={collapsed}
            />
          </div>

          <div className="min-w-0 space-y-1">
            {collapsed ? (
              <div className="mx-2 border-t border-sidebar-border" aria-hidden />
            ) : (
              <button
                type="button"
                aria-expanded={projectsOpen}
                aria-controls="sidebar-projects-list"
                aria-label={t("nav.toggleProjects")}
                onClick={toggleProjects}
                className="flex w-full items-center gap-1 rounded-md px-2 py-1 text-start text-[0.65rem] font-medium tracking-[0.06em] text-muted-foreground uppercase transition-colors hover:bg-sidebar-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronRight
                  aria-hidden
                  className={cn(
                    "size-3 shrink-0 transition-transform duration-[var(--vx-duration-feedback)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none",
                    projectsOpen && "rotate-90",
                  )}
                />
                <span className="truncate">{t("nav.recentProjects")}</span>
                {projects.length > 0 && (
                  <span className="ms-auto font-mono text-[0.625rem] opacity-70 tabular">
                    {projects.length}
                  </span>
                )}
              </button>
            )}

            {(collapsed || projectsOpen) && (
              <div id="sidebar-projects-list" className="min-w-0 space-y-0.5">
                {projects.length === 0 ? (
                  !collapsed && (
                    <p className="px-2.5 py-1 text-xs text-muted-foreground/70">{t("nav.noProjects")}</p>
                  )
                ) : (
                  <>
                    {visibleProjects.map((p) => {
                      const href = `/projects/${p.key}`;
                      const active = pathname === href || pathname.startsWith(`${href}/`);
                      return (
                        <SidebarProjectItem
                          key={p.id}
                          project={p}
                          active={active}
                          collapsed={collapsed}
                        />
                      );
                    })}
                    {!collapsed && hiddenProjectsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowAllProjects((v) => !v)}
                        className="flex w-full items-center rounded-md px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-sidebar-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {showAllProjects
                          ? t("nav.showLessProjects")
                          : t("nav.showMoreProjects", { count: hiddenProjectsCount })}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {isAdmin && (
            <div className="space-y-1">
              {collapsed ? (
                <>
                  <div className="mx-2 border-t border-sidebar-border" aria-hidden />
                  <NavLink
                    href="/admin/users"
                    icon={Shield}
                    label={t("nav.admin")}
                    activeOverride={onAdminPage}
                    collapsed
                  />
                </>
              ) : (
                <>
                  <button
                    type="button"
                    aria-expanded={adminOpen}
                    aria-controls="sidebar-admin-list"
                    aria-label={t("nav.toggleAdmin")}
                    onClick={toggleAdmin}
                    className="flex w-full items-center gap-1 rounded-md px-2 py-1 text-start text-[0.65rem] font-medium tracking-[0.06em] text-muted-foreground uppercase transition-colors hover:bg-sidebar-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronRight
                      aria-hidden
                      className={cn(
                        "size-3 shrink-0 transition-transform duration-[var(--vx-duration-feedback)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none",
                        adminOpen && "rotate-90",
                      )}
                    />
                    <span className="truncate">{t("nav.admin")}</span>
                    {!adminOpen && onAdminPage && (
                      <span aria-hidden className="ms-auto size-1.5 rounded-full bg-primary" />
                    )}
                  </button>
                  {adminOpen && (
                    <div id="sidebar-admin-list" className="space-y-0.5">
                      <NavLink href="/admin/users" icon={Users} label={t("nav.users")} compact />
                      <NavLink href="/admin/departments" icon={Building2} label={t("nav.departments")} compact />
                      <NavLink href="/admin/task-config" icon={SlidersHorizontal} label={t("nav.taskConfig")} compact />
                      <NavLink href="/admin/webhooks" icon={Webhook} label={t("nav.webhooks")} compact />
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </nav>
      </div>

      <div className={cn("space-y-0.5 border-t border-sidebar-border", collapsed ? "p-1.5" : "p-2.5")}>
        <NavLink
          href="/api-keys"
          icon={KeyRound}
          label={t("nav.apiKeys")}
          accent="agent"
          compact
          collapsed={collapsed}
        />
        <NavLink href="/guide" icon={CircleHelp} label={t("nav.guide")} compact collapsed={collapsed} />

      </div>
    </div>
  );
}

function SidebarProjectItem({
  project,
  active,
  collapsed,
}: {
  project: PickerProject;
  active: boolean;
  collapsed: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const serverSig = `${project.color ?? ""}|${project.icon ?? ""}`;
  const [optimistic, setOptimistic] = useState<{
    fromSig: string;
    color: string;
    icon: ProjectIconKey | null;
  } | null>(null);

  const effectiveAppearance =
    optimistic && optimistic.fromSig === serverSig
      ? { color: optimistic.color, icon: optimistic.icon }
      : {
          color: project.color ?? PROJECT_COLORS[0],
          icon: normalizeProjectIcon(project.icon),
        };

  const displayProject = {
    key: project.key,
    color: effectiveAppearance.color,
    icon: effectiveAppearance.icon,
  };
  const href = `/projects/${project.key}`;

  async function handleQuickSave(next: { color: string; icon: ProjectIconKey | null }) {
    setOptimistic({ fromSig: serverSig, color: next.color, icon: next.icon });
    setSaving(true);
    try {
      await api(`/projects/${project.key}`, {
        method: "PATCH",
        body: { color: next.color, icon: next.icon },
      });
      toast.success(t("projects.appearance.saved"));
      router.refresh();
    } catch {
      setOptimistic(null);
      toast.error(t("errors.generic"));
    } finally {
      setSaving(false);
    }
  }

  if (collapsed) {
    return (
      <RailTooltip enabled label={`${project.key} · ${project.name}`}>
        <Link
          href={href}
          aria-current={active ? "page" : undefined}
          aria-label={`${project.key} · ${project.name}`}
          className={cn(
            "group relative flex min-h-9 w-full min-w-0 items-center justify-center overflow-hidden rounded-md px-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            active ? ACTIVE_PILL : INACTIVE_PILL,
          )}
        >
          <ProjectBadge project={displayProject} size="md" />
        </Link>
      </RailTooltip>
    );
  }

  return (
    <div className="group/proj relative flex min-w-0 items-center">
      <Tooltip>
        <TooltipTrigger asChild>
          <Link
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex min-h-8 w-full min-w-0 items-center gap-2 overflow-hidden rounded-md px-2 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              project.canManage && "pe-7",
              active ? ACTIVE_PILL : INACTIVE_PILL,
            )}
          >
            <ProjectBadge project={displayProject} size="sm" />
            <span className="min-w-0 flex-1 truncate text-[0.8125rem]">{project.name}</span>
          </Link>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={8}>
          <span className="font-mono text-[11px] opacity-75">{project.key}</span>
          <span>{project.name}</span>
        </TooltipContent>
      </Tooltip>
      {project.canManage && (
        <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t("nav.customizeProject")}
              title={t("nav.customizeProject")}
              className={cn(
                "absolute end-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                popoverOpen
                  ? "opacity-100"
                  : "opacity-0 group-hover/proj:opacity-100 group-focus-within/proj:opacity-100 [@media(hover:none)]:opacity-100",
              )}
            >
              <Palette className="size-3.5" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent side="right" align="start" sideOffset={8} className="w-64 p-3">
            <p className="mb-2 text-xs font-medium text-foreground">{t("nav.customizeProject")}</p>
            <ProjectAppearancePicker
              compact
              projectKey={project.key}
              value={effectiveAppearance}
              onChange={handleQuickSave}
              disabled={saving}
            />
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

function TopBar({
  onOpenMenu,
  sidebarCollapsed,
  onToggleSidebar,
  shortcutLabel,
}: {
  onOpenMenu: () => void;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  shortcutLabel: string;
}) {
  const t = useTranslations("topbar");
  const tNav = useTranslations("nav");
  const pathname = usePathname();
  const { projects } = useAppData();
  const openNewTask = useNewTask();
  const projectMatch = pathname.match(/^\/projects\/([^/]+)/);
  const currentProjectKey = projectMatch ? decodeURIComponent(projectMatch[1]).toUpperCase() : null;
  const currentProject = currentProjectKey
    ? projects.find((p) => p.key.toUpperCase() === currentProjectKey)
    : undefined;
  return (
    <header
      style={{ viewTransitionName: "vx-topbar" }}
      className="sticky top-0 z-30 flex min-h-14 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur-md sm:px-5"
    >
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        onClick={onOpenMenu}
        aria-label={t("openMenu")}
      >
        <Menu />
      </Button>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="hidden size-8 shrink-0 text-muted-foreground hover:text-foreground lg:inline-flex"
            onClick={onToggleSidebar}
            aria-label={sidebarCollapsed ? tNav("expandSidebar") : tNav("collapseSidebar")}
            aria-expanded={!sidebarCollapsed}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen aria-hidden className="size-4" />
            ) : (
              <PanelLeftClose aria-hidden className="size-4" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="flex items-center gap-2">
          <span>{sidebarCollapsed ? tNav("expandSidebar") : tNav("collapseSidebar")}</span>
          <kbd className="rounded bg-background/20 px-1 py-0.5 font-mono text-[10px]">
            {shortcutLabel}
          </kbd>
        </TooltipContent>
      </Tooltip>
      <GlobalSearch />
      <div className="ms-auto flex items-center gap-1">
        <RefreshButton />
        <Button
          size="sm"
          className="min-h-8 gap-1.5"
          onClick={() => openNewTask(currentProject ? { projectId: currentProject.id } : undefined)}
        >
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
