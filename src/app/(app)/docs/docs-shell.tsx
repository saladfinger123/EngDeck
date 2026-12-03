"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  Building2,
  ChevronRight,
  ChevronsLeft,
  Clock,
  Eye,
  FileClock,
  FileText,
  History,
  Layers,
  Library,
  PanelLeft,
  PanelLeftOpen,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  TableProperties,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CreateDocDialog, type CreateDocDefaults } from "@/components/docs/create-doc-dialog";
import { ProjectBadge } from "@/components/project-badge";
import { ancestorIds, countSpaceDocs, filterVisibleDocProjects, indexTree, type TreeData } from "@/components/docs/tree";
import { computeDocsAutoOpenKeys, filterDocTreeNodes } from "@/lib/nav-state";
import type { DocTreeNode } from "@/server/services/docs";
import { cn } from "@/lib/utils";
import { TrashPanel } from "./trash-panel";

const TREE_DEFAULT_WIDTH = 288;
const TREE_MIN_WIDTH = 220;
const TREE_MAX_WIDTH = 440;
const TREE_WIDTH_KEY = "engdeck:docs-tree-width";
const TREE_COLLAPSED_KEY = "engdeck:docs-tree-collapsed";

const DOC_ACTIVE_PILL =
  "bg-sidebar-accent font-semibold text-sidebar-accent-foreground ring-1 ring-inset ring-primary/20";
const DOC_INACTIVE_PILL =
  "text-sidebar-foreground/85 hover:bg-sidebar-hover hover:text-foreground";

function clampTreeWidth(width: number) {
  if (!Number.isFinite(width)) return TREE_DEFAULT_WIDTH;
  return Math.min(TREE_MAX_WIDTH, Math.max(TREE_MIN_WIDTH, Math.round(width)));
}

type Ctx = {
  data: TreeData;
  openCreate: (d?: CreateDocDefaults) => void;
  openTree: () => void;
  treeCollapsed: boolean;
  toggleTreeCollapsed: () => void;
};
const DocsCtx = createContext<Ctx | null>(null);

export function useDocs() {
  const v = useContext(DocsCtx);
  if (!v) throw new Error("useDocs must be used inside the knowledge base");
  return v;
}

export function DocsShell({ data, children }: { data: TreeData; children: React.ReactNode }) {
  const t = useTranslations("docs");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const showTrash = pathname === "/docs" && searchParams.get("view") === "trash";
  const [create, setCreate] = useState<{ open: boolean; defaults?: CreateDocDefaults; nonce: number }>({
    open: false,
    nonce: 0,
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  const [treeWidth, setTreeWidth] = useState(TREE_DEFAULT_WIDTH);
  const [treeCollapsed, setTreeCollapsed] = useState(false);
  const [resizing, setResizing] = useState(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
  }

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const storedCollapsed = window.localStorage.getItem(TREE_COLLAPSED_KEY);
        if (storedCollapsed === "true") setTreeCollapsed(true);
        const storedWidth = Number(window.localStorage.getItem(TREE_WIDTH_KEY));
        if (storedWidth > 0) setTreeWidth(clampTreeWidth(storedWidth));
      } catch {
        // Keep defaults when storage is unavailable.
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  const persistTreeWidth = useCallback((width: number) => {
    try {
      window.localStorage.setItem(TREE_WIDTH_KEY, String(width));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const toggleTreeCollapsed = useCallback(() => {
    setTreeCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(TREE_COLLAPSED_KEY, String(next));
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  const startResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragCleanupRef.current?.();

      const startX = e.clientX;
      const startWidth = treeWidth;
      const rtl = document.dir === "rtl";
      let latest = startWidth;

      setResizing(true);
      document.body.classList.add("select-none", "cursor-col-resize");

      const onMove = (ev: PointerEvent) => {
        const delta = rtl ? startX - ev.clientX : ev.clientX - startX;
        latest = clampTreeWidth(startWidth + delta);
        setTreeWidth(latest);
      };

      const finish = () => {
        cleanup();
        persistTreeWidth(latest);
      };

      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        document.body.classList.remove("select-none", "cursor-col-resize");
        setResizing(false);
        dragCleanupRef.current = null;
      };

      dragCleanupRef.current = cleanup;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    },
    [persistTreeWidth, treeWidth],
  );

  const resetTreeWidth = useCallback(() => {
    setTreeWidth(TREE_DEFAULT_WIDTH);
    persistTreeWidth(TREE_DEFAULT_WIDTH);
  }, [persistTreeWidth]);

  const onResizeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      let next: number | null = null;
      if (e.key === "ArrowLeft") next = clampTreeWidth(treeWidth - 16);
      else if (e.key === "ArrowRight") next = clampTreeWidth(treeWidth + 16);
      else if (e.key === "Home") next = TREE_MIN_WIDTH;
      else if (e.key === "End") next = TREE_MAX_WIDTH;
      if (next === null) return;
      e.preventDefault();
      setTreeWidth(next);
      persistTreeWidth(next);
    },
    [persistTreeWidth, treeWidth],
  );

  const openCreate = useCallback(
    (defaults?: CreateDocDefaults) => setCreate((s) => ({ open: true, defaults, nonce: s.nonce + 1 })),
    [],
  );
  const openTree = useCallback(() => setMobileOpen(true), []);
  const ctx = useMemo(
    () => ({ data, openCreate, openTree, treeCollapsed, toggleTreeCollapsed }),
    [data, openCreate, openTree, treeCollapsed, toggleTreeCollapsed],
  );

  return (
    <DocsCtx.Provider value={ctx}>
      <div className="flex min-h-[calc(100svh-3.5rem)]">
        {!treeCollapsed && (
          <>
            <aside
              className="vx-print-hide sticky top-14 hidden h-[calc(100svh-3.5rem)] shrink-0 border-e border-border bg-sidebar/40 dark:bg-card/60 md:block"
              style={{ width: treeWidth }}
            >
              <div className="h-full">
                <DocTree onCollapse={toggleTreeCollapsed} />
              </div>
            </aside>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t("resizeTree")}
              aria-valuemin={TREE_MIN_WIDTH}
              aria-valuemax={TREE_MAX_WIDTH}
              aria-valuenow={treeWidth}
              tabIndex={0}
              title={t("resizeTree")}
              onPointerDown={startResize}
              onDoubleClick={resetTreeWidth}
              onKeyDown={onResizeKeyDown}
              className="vx-print-hide group/resize sticky top-14 z-20 -ms-1 hidden h-[calc(100svh-3.5rem)] w-2 shrink-0 cursor-col-resize items-stretch justify-center outline-none md:flex"
            >
              <span
                className={cn(
                  "my-2 w-0.5 rounded-full transition-colors",
                  resizing
                    ? "bg-primary/70"
                    : "bg-transparent group-hover/resize:bg-primary/50 group-focus-visible/resize:bg-primary/60",
                )}
              />
            </div>
          </>
        )}
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="w-72 overscroll-contain border-sidebar-border bg-sidebar p-0">
            <SheetTitle className="sr-only">{t("tree")}</SheetTitle>
            <div className="h-full">
              <DocTree inSheet />
            </div>
          </SheetContent>
        </Sheet>
        <div className="min-w-0 flex-1">
          {showTrash ? <TrashPanel headerActions={<OpenTreeButton />} /> : children}
        </div>
      </div>
      <CreateDocDialog
        key={create.nonce}
        open={create.open}
        defaults={create.defaults}
        data={data}
        onOpenChange={(open) => setCreate((s) => ({ ...s, open }))}
      />
    </DocsCtx.Provider>
  );
}

export function OpenTreeButton() {
  const t = useTranslations("docs");
  const { openTree, treeCollapsed, toggleTreeCollapsed } = useDocs();
  return (
    <>
      <Button variant="outline" size="sm" className="vx-print-hide md:hidden" onClick={openTree}>
        <PanelLeft />
        {t("openTree")}
      </Button>
      {treeCollapsed && (
        <Button
          variant="outline"
          size="sm"
          className="vx-print-hide hidden md:inline-flex"
          onClick={toggleTreeCollapsed}
          aria-label={t("showTree")}
          title={t("showTree")}
        >
          <PanelLeftOpen />
          {t("showTree")}
        </Button>
      )}
    </>
  );
}

function DocTree({ onCollapse, inSheet = false }: { onCollapse?: () => void; inSheet?: boolean }) {
  const t = useTranslations("docs");
  const { data, openCreate } = useDocs();
  const pathname = usePathname();
  const params = useSearchParams();
  const activeId = Number(pathname.match(/^\/docs\/(\d+)/)?.[1] ?? 0);

  const [filterQuery, setFilterQuery] = useState("");
  const trimmedQuery = filterQuery.trim().toLowerCase();

  const fullIndex = useMemo(() => indexTree(data.nodes), [data.nodes]);
  const spaceDocCounts = useMemo(() => countSpaceDocs(data.nodes), [data.nodes]);
  const filtered = useMemo(
    () => filterDocTreeNodes(data.nodes, filterQuery),
    [data.nodes, filterQuery],
  );
  const index = useMemo(
    () => (trimmedQuery ? indexTree(filtered.nodes) : fullIndex),
    [filtered.nodes, fullIndex, trimmedQuery],
  );

  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const active = activeId ? fullIndex.byId.get(activeId) : undefined;

  const spaceParam = params.get("space");
  const autoOpen = useMemo(() => {
    const rootCounts = new Map<string, number>();
    for (const [k, list] of fullIndex.roots.entries()) {
      rootCounts.set(k, list.length);
    }
    const keys = computeDocsAutoOpenKeys({
      projects: data.spaces.projects,
      rootCounts,
      activeNode: active,
      ancestorDocIds: active ? ancestorIds(fullIndex.byId, active.id) : [],
    });
    if (spaceParam) keys.add(spaceParam);
    return keys;
  }, [active, data.spaces.projects, fullIndex, spaceParam]);

  const isOpen = (k: string, forceOpen = false) => {
    if (trimmedQuery && forceOpen) return true;
    return expanded.has(k) !== autoOpen.has(k);
  };

  const toggle = (k: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const view = pathname === "/docs" ? (params.get("view") ?? "recent") : null;
  const primaryViews = [
    { view: "recent", icon: History, accent: "default" as const },
    { view: "ai_context", icon: Sparkles, accent: "agent" as const },
    { view: "baselines", icon: ShieldCheck, accent: "default" as const },
    { view: "drafts", icon: FileClock, accent: "default" as const },
  ] as const;
  const personalViews = [
    { view: "favorites", icon: Star, accent: "default" as const },
    { view: "following", icon: Eye, accent: "default" as const },
    { view: "visited", icon: Clock, accent: "default" as const },
    { view: "trash", icon: Trash2, accent: "default" as const },
  ] as const;

  const baseProjects = filterVisibleDocProjects(data.spaces.projects, data.nodes);
  // Show engineering discipline spaces, departments with doc space enabled, or legacy departments holding docs.
  const baseDisciplines = data.spaces.departments.filter(
    (d) => !!d.hasDocSpace || !!d.code || fullIndex.roots.has(`department:${d.id}`),
  );

  const projects = trimmedQuery
    ? baseProjects.filter(
        (p) =>
          filtered.forceOpenSpaces.has(`project:${p.id}`) ||
          `${p.key} ${p.name}`.toLowerCase().includes(trimmedQuery),
      )
    : baseProjects;

  const disciplines = trimmedQuery
    ? baseDisciplines.filter(
        (d) =>
          filtered.forceOpenSpaces.has(`department:${d.id}`) ||
          d.name.toLowerCase().includes(trimmedQuery),
      )
    : baseDisciplines;

  const showOrgSpace =
    !trimmedQuery ||
    filtered.forceOpenSpaces.has("org") ||
    t("orgSpace").toLowerCase().includes(trimmedQuery);

  const renderNodes = (list: DocTreeNode[], depth: number, canCreate: boolean): React.ReactNode =>
    list.map((n) => {
      const kids = index.byParent.get(n.id) ?? [];
      const k = `doc:${n.id}`;
      const open = isOpen(k, filtered.forceOpenDocIds.has(n.id));
      const superseded = n.docStatus === "superseded";
      return (
        <li key={n.id} className="min-w-0">
          <div
            className={cn(
              "group flex min-h-7 min-w-0 items-center gap-1 rounded-md ps-1 pe-1 text-sm transition-colors",
              n.id === activeId ? DOC_ACTIVE_PILL : DOC_INACTIVE_PILL,
              superseded && "opacity-60",
            )}
          >
            <button
              type="button"
              onClick={() => toggle(k)}
              className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted",
                !kids.length && "w-2 invisible",
              )}
              aria-label={n.title}
              aria-expanded={open}
            >
              <ChevronRight
                className={cn(
                  "size-3.5 transition-transform duration-[var(--vx-duration-feedback)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none",
                  open && "rotate-90",
                )}
              />
            </button>
            <Link
              href={`/docs/${n.id}`}
              aria-current={n.id === activeId ? "page" : undefined}
              title={n.docNo ? `${n.docNo} · ${n.title}` : n.title}
              className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5"
            >
              {n.pinnedForAi ? (
                <Sparkles className="size-3.5 shrink-0 text-agent" />
              ) : (
                <FileText
                  className={cn("size-3.5 shrink-0", n.id === activeId ? "text-primary" : "opacity-60")}
                />
              )}
              <span className={cn("truncate text-[0.8125rem]", superseded && "line-through")}>
                {n.title}
              </span>
            </Link>
            {canCreate && (
              <button
                type="button"
                onClick={() =>
                  openCreate({
                    scope: n.scope,
                    departmentId: n.departmentId,
                    projectId: n.projectId,
                    parentId: n.id,
                  })
                }
                className="hidden min-h-6 min-w-6 shrink-0 items-center justify-center rounded text-muted-foreground group-hover:flex group-focus-within:flex hover:bg-muted [@media(hover:none)]:flex"
                aria-label={t("newSub")}
                title={t("newSub")}
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          {open && kids.length > 0 && (
            <ul className="ms-3 mt-0.5 space-y-0.5 border-s border-border/60 ps-1.5">
              {renderNodes(kids, depth + 1, canCreate)}
            </ul>
          )}
        </li>
      );
    });

  const renderSpace = ({
    k,
    label,
    icon,
    canCreate,
    create,
    archived,
    registerHref,
  }: {
    k: string;
    label: string;
    icon: React.ReactNode;
    canCreate: boolean;
    create: CreateDocDefaults;
    archived?: boolean;
    registerHref?: string;
  }) => {
    const filteredRoots = index.roots.get(k) ?? [];
    const fallbackRoots = trimmedQuery && filteredRoots.length === 0 ? (fullIndex.roots.get(k) ?? []) : filteredRoots;
    const roots = trimmedQuery ? fallbackRoots : filteredRoots;
    const totalCount = spaceDocCounts.get(k) ?? 0;
    const open = isOpen(k, trimmedQuery.length > 0);
    return (
      <li key={k} className="min-w-0">
        <div className="group flex min-h-7 min-w-0 items-center gap-1 rounded-md pe-1 text-sm text-sidebar-foreground hover:bg-sidebar-hover hover:text-foreground">
          <button
            type="button"
            onClick={() => toggle(k)}
            className="flex min-w-0 flex-1 items-center gap-1.5 ps-1 text-start"
            aria-expanded={open}
          >
            <ChevronRight
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground transition-transform duration-[var(--vx-duration-feedback)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none",
                open && "rotate-90",
              )}
            />
            {icon}
            <span className="truncate text-[0.8125rem] font-medium">{label}</span>
            {archived && (
              <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                {t("archivedBadge")}
              </span>
            )}
            {totalCount > 0 && (
              <span className="ms-auto shrink-0 font-mono text-[11px] text-muted-foreground tabular">
                {totalCount}
              </span>
            )}
          </button>
          {registerHref && (
            <Link
              href={registerHref}
              className="hidden min-h-6 min-w-6 shrink-0 items-center justify-center rounded text-muted-foreground group-hover:flex group-focus-within:flex hover:bg-muted [@media(hover:none)]:flex"
              aria-label={t("openProjectRegister")}
              title={t("openProjectRegister")}
            >
              <TableProperties className="size-3.5" aria-hidden="true" />
            </Link>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={() => openCreate(create)}
              className="hidden min-h-6 min-w-6 shrink-0 items-center justify-center rounded text-muted-foreground group-hover:flex group-focus-within:flex hover:bg-muted [@media(hover:none)]:flex"
              aria-label={t("new")}
              title={t("new")}
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        {open &&
          (roots.length ? (
            <ul className="ms-2 mt-0.5 space-y-0.5 border-s border-border/50 ps-1.5">
              {renderNodes(roots, 1, canCreate)}
            </ul>
          ) : (
            <p className="py-1 ps-8 text-xs text-muted-foreground/70">{t("noPages")}</p>
          ))}
      </li>
    );
  };

  type QuickView = "recent" | "ai_context" | "baselines" | "drafts" | "favorites" | "following" | "visited" | "trash";
  const renderQuickPill = (q: {
    view: QuickView;
    icon: typeof History;
    accent: "default" | "agent";
  }) => {
    const activePill = view === q.view;
    return (
      <Link
        key={q.view}
        href={q.view === "recent" ? "/docs" : `/docs?view=${q.view}`}
        aria-current={activePill ? "page" : undefined}
        className={cn(
          "flex min-h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          activePill ? DOC_ACTIVE_PILL : DOC_INACTIVE_PILL,
        )}
      >
        <q.icon
          className={cn(
            "size-3.5 shrink-0",
            q.accent === "agent" ? "text-agent" : activePill ? "text-primary" : "opacity-70",
          )}
        />
        <span className="truncate">{t(`views.${q.view}`)}</span>
      </Link>
    );
  };

  const noFilterMatches =
    Boolean(trimmedQuery) && projects.length === 0 && disciplines.length === 0 && !showOrgSpace;

  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex items-center gap-1 border-b border-sidebar-border/60 px-2.5", inSheet ? "py-3 pe-11" : "py-2")}>
        <div className="relative min-w-0 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder={t("filterTree")}
            aria-label={t("filterTree")}
            className="h-7 w-full rounded-md border border-input bg-background/80 ps-7 pe-6 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery("")}
              aria-label={t("clearFilter")}
              className="absolute end-1 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3" aria-hidden />
            </button>
          )}
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" onClick={() => openCreate()} aria-label={t("new")}>
              <Plus />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t("new")}</TooltipContent>
        </Tooltip>
        {onCollapse && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-sm" variant="ghost" onClick={onCollapse} aria-label={t("hideTree")}>
                <ChevronsLeft />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t("hideTree")}</TooltipContent>
          </Tooltip>
        )}
      </div>

      <div className="vx-scroll-shadows min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-width:thin] [scrollbar-gutter:stable]">
        <div className="space-y-4 px-2 pt-2.5 pe-2.5 pb-6">
          <nav aria-label={t("tree")} className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1">{primaryViews.map(renderQuickPill)}</div>
            <div className="grid grid-cols-2 gap-1 border-t border-sidebar-border/50 pt-1.5">
              {personalViews.map(renderQuickPill)}
            </div>
          </nav>

          {noFilterMatches ? (
            <p className="px-2 py-4 text-center text-xs text-muted-foreground">{t("noMatchingDocs")}</p>
          ) : (
            <>
              {projects.length > 0 && (
                <section className="space-y-1">
                  <p className="px-2 text-[0.65rem] font-medium tracking-[0.06em] text-muted-foreground uppercase">
                    {t("spaces.project")}
                  </p>
                  <ul className="space-y-0.5">
                    {projects.map((p) =>
                      renderSpace({
                        k: `project:${p.id}`,
                        label: `${p.key} · ${p.name}`,
                        icon: <ProjectBadge project={p} size="sm" />,
                        canCreate: p.canCreate,
                        create: { scope: "project", projectId: p.id },
                        archived: p.status !== "active",
                        registerHref: `/projects/${p.key}?tab=docs`,
                      }),
                    )}
                  </ul>
                </section>
              )}

              {disciplines.length > 0 && (
                <section className="space-y-1">
                  <p className="px-2 text-[0.65rem] font-medium tracking-[0.06em] text-muted-foreground uppercase">
                    {t("spaces.department")}
                  </p>
                  <ul className="space-y-0.5">
                    {disciplines.map((d) =>
                      renderSpace({
                        k: `department:${d.id}`,
                        label: d.name,
                        icon: d.code ? <Layers className="size-3.5 shrink-0 text-muted-foreground" /> : <Building2 className="size-3.5 shrink-0 text-muted-foreground" />,
                        canCreate: d.canCreate,
                        create: { scope: "department", departmentId: d.id },
                      }),
                    )}
                  </ul>
                </section>
              )}

              {showOrgSpace && (
                <section className="space-y-1">
                  <p className="px-2 text-[0.65rem] font-medium tracking-[0.06em] text-muted-foreground uppercase">
                    {t("spaces.org")}
                  </p>
                  <ul className="space-y-0.5">
                    {renderSpace({
                      k: "org",
                      label: t("orgSpace"),
                      icon: <Library className="size-3.5 shrink-0 text-muted-foreground" />,
                      canCreate: true,
                      create: { scope: "org" },
                    })}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
