"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ChevronRight,
  Clock,
  Eye,
  FileClock,
  FileText,
  History,
  Layers,
  Library,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ShieldCheck,
  Sparkles,
  Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { CreateDocDialog, type CreateDocDefaults } from "@/components/docs/create-doc-dialog";
import { ancestorIds, indexTree, type TreeData } from "@/components/docs/tree";
import type { DocTreeNode } from "@/server/services/docs";
import { cn } from "@/lib/utils";

const TREE_DEFAULT_WIDTH = 288;
const TREE_MIN_WIDTH = 220;
const TREE_MAX_WIDTH = 440;
const TREE_WIDTH_KEY = "engdeck:docs-tree-width";
const TREE_COLLAPSED_KEY = "engdeck:docs-tree-collapsed";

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
  const [create, setCreate] = useState<{ open: boolean; defaults?: CreateDocDefaults; nonce: number }>({ open: false, nonce: 0 });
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

  const openCreate = useCallback((defaults?: CreateDocDefaults) => setCreate((s) => ({ open: true, defaults, nonce: s.nonce + 1 })), []);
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
            <aside className="sticky top-14 hidden h-[calc(100svh-3.5rem)] shrink-0 border-e border-sidebar-border bg-sidebar/50 md:block" style={{ width: treeWidth }}>
              <div className="h-full"><DocTree onCollapse={toggleTreeCollapsed} /></div>
            </aside>
            <div role="separator" aria-orientation="vertical" aria-label={t("resizeTree")} aria-valuemin={TREE_MIN_WIDTH} aria-valuemax={TREE_MAX_WIDTH} aria-valuenow={treeWidth} tabIndex={0} title={t("resizeTree")} onPointerDown={startResize} onDoubleClick={resetTreeWidth} onKeyDown={onResizeKeyDown} className="group/resize sticky top-14 z-20 -ms-1 hidden h-[calc(100svh-3.5rem)] w-2 shrink-0 cursor-col-resize items-stretch justify-center outline-none md:flex">
              <span className={cn("my-2 w-0.5 rounded-full transition-colors", resizing ? "bg-primary/70" : "bg-transparent group-hover/resize:bg-primary/50 group-focus-visible/resize:bg-primary/60")} />
            </div>
          </>
        )}
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="vx-atmosphere w-72 overscroll-contain border-sidebar-border bg-sidebar p-0">
            <div className="vx-atmosphere-layer opacity-50" aria-hidden />
            <SheetTitle className="sr-only">{t("tree")}</SheetTitle>
            <div className="relative z-10 h-full">
              <DocTree />
            </div>
          </SheetContent>
        </Sheet>
        <div className="min-w-0 flex-1">{children}</div>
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
      <Button variant="outline" size="sm" className="md:hidden" onClick={openTree}>
        <PanelLeft />
        {t("openTree")}
      </Button>
      {treeCollapsed && (
        <Button
          variant="outline"
          size="sm"
          className="hidden md:inline-flex"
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

function DocTree({ onCollapse }: { onCollapse?: () => void }) {
  const t = useTranslations("docs");
  const { data, openCreate } = useDocs();
  const pathname = usePathname();
  const params = useSearchParams();
  const activeId = Number(pathname.match(/^\/docs\/(\d+)/)?.[1] ?? 0);
  const index = useMemo(() => indexTree(data.nodes), [data.nodes]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const active = activeId ? index.byId.get(activeId) : undefined;
  const autoOpen = useMemo(() => {
    const s = new Set<string>();
    // Active projects are expanded by default for immediate engineering access.
    for (const p of data.spaces.projects) {
      if (p.status === "active") s.add(`project:${p.id}`);
    }
    if (!active) return s;
    for (const id of ancestorIds(index.byId, active.id)) s.add(`doc:${id}`);
    s.add(active.scope === "org" ? "org" : active.scope === "department" ? `department:${active.departmentId}` : `project:${active.projectId}`);
    return s;
  }, [active, data.spaces.projects, index]);

  const isOpen = (k: string) => expanded.has(k) !== autoOpen.has(k);
  const toggle = (k: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const view = pathname === "/docs" ? (params.get("view") ?? "recent") : null;
  const quick = [
    { view: "ai_context", icon: Sparkles, accent: "agent" as const },
    { view: "baselines", icon: ShieldCheck, accent: "default" as const },
    { view: "drafts", icon: FileClock, accent: "default" as const },
    { view: "recent", icon: History, accent: "default" as const },
    { view: "favorites", icon: Star, accent: "default" as const },
    { view: "following", icon: Eye, accent: "default" as const },
    { view: "visited", icon: Clock, accent: "default" as const },
  ] as const;

  const projects = data.spaces.projects.filter((p) => (p.status === "active" && p.canCreate) || index.roots.has(`project:${p.id}`));
  // Show engineering discipline spaces (departments with discipline code) plus any legacy department holding docs.
  const disciplines = data.spaces.departments.filter((d) => !!d.code || index.roots.has(`department:${d.id}`));

  const renderNodes = (list: DocTreeNode[], depth: number, canCreate: boolean): React.ReactNode =>
    list.map((n) => {
      const kids = index.byParent.get(n.id) ?? [];
      const k = `doc:${n.id}`;
      const open = isOpen(k);
      const superseded = n.docStatus === "superseded";
      return (
        <li key={n.id} className="min-w-0">
          <div
            className={cn(
              "group flex min-h-7 min-w-0 items-center gap-1 rounded-md pe-1 text-sm transition-colors",
              n.id === activeId ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60",
              superseded && "opacity-60",
            )}
            style={{ paddingInlineStart: 4 + (depth - 1) * 12 }}
          >
            <button
              type="button"
              onClick={() => toggle(k)}
              className={cn("flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted", !kids.length && "w-2 invisible")}
              aria-label={n.title}
              aria-expanded={open}
            >
              <ChevronRight className={cn("size-3.5 transition-transform duration-[var(--vx-duration-feedback)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none", open && "rotate-90")} />
            </button>
            <Link
              href={`/docs/${n.id}`}
              aria-current={n.id === activeId ? "page" : undefined}
              title={n.docNo ? `${n.docNo} · ${n.title}` : n.title}
              className="flex min-w-0 flex-1 items-center gap-1.5"
            >
              {n.pinnedForAi ? (
                <Sparkles className="size-3.5 shrink-0 text-agent" />
              ) : (
                <FileText className={cn("size-3.5 shrink-0", n.id === activeId ? "text-primary" : "opacity-60")} />
              )}
              <span className={cn("truncate", superseded && "line-through")}>{n.title}</span>
            </Link>
            {canCreate && (
              <button
                type="button"
                onClick={() => openCreate({ scope: n.scope, departmentId: n.departmentId, projectId: n.projectId, parentId: n.id })}
                className="hidden min-h-6 min-w-6 shrink-0 items-center justify-center rounded text-muted-foreground group-hover:flex group-focus-within:flex hover:bg-muted [@media(hover:none)]:flex"
                aria-label={t("newSub")}
                title={t("newSub")}
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          {open && kids.length > 0 && <ul>{renderNodes(kids, depth + 1, canCreate)}</ul>}
        </li>
      );
    });

  const renderSpace = ({ k, label, icon, canCreate, create }: { k: string; label: string; icon: React.ReactNode; canCreate: boolean; create: CreateDocDefaults }) => {
    const roots = index.roots.get(k) ?? [];
    const open = isOpen(k);
    return (
      <li key={k} className="min-w-0">
        <div className="group flex min-h-7 min-w-0 items-center gap-1 rounded-md pe-1 text-sm text-sidebar-foreground hover:bg-sidebar-accent/60">
          <button type="button" onClick={() => toggle(k)} className="flex min-w-0 flex-1 items-center gap-1.5 ps-1 text-start" aria-expanded={open}>
            <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform duration-[var(--vx-duration-feedback)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none", open && "rotate-90")} />
            {icon}
            <span className="truncate font-medium">{label}</span>
            {roots.length > 0 && <span className="shrink-0 text-xs text-muted-foreground tabular">{roots.length}</span>}
          </button>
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
        {open && (roots.length ? <ul className="mt-0.5">{renderNodes(roots, 1, canCreate)}</ul> : <p className="py-1 ps-9 text-xs text-muted-foreground/70">{t("noPages")}</p>)}
      </li>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <Link href="/docs" className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <Library className="size-4 shrink-0 text-primary" />
          <span className="truncate">{t("title")}</span>
        </Link>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button size="icon-sm" variant="ghost" onClick={() => openCreate()} aria-label={t("new")} title={t("new")}>
            <Plus />
          </Button>
          {onCollapse && (
            <Button size="icon-sm" variant="ghost" onClick={onCollapse} aria-label={t("hideTree")} title={t("hideTree")}>
              <PanelLeftClose />
            </Button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-width:thin] [scrollbar-gutter:stable]">
        <div className="space-y-5 px-2 pe-2.5 pb-6">
          <nav className="space-y-0.5">
            {quick.map((q) => (
              <Link
                key={q.view}
                href={q.view === "recent" ? "/docs" : `/docs?view=${q.view}`}
                aria-current={view === q.view ? "page" : undefined}
                className={cn(
                  "flex min-h-7 min-w-0 items-center gap-2 rounded-md px-2 text-sm transition-colors",
                  view === q.view ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60",
                )}
              >
                <q.icon
                  className={cn(
                    "size-3.5 shrink-0",
                    q.accent === "agent" ? "text-agent" : view === q.view ? "text-primary" : "opacity-70",
                  )}
                />
                <span className="truncate">{t(`views.${q.view}`)}</span>
              </Link>
            ))}
          </nav>

          {projects.length > 0 && (
            <section className="space-y-1">
              <p className="px-2 text-xs font-medium text-muted-foreground">{t("spaces.project")}</p>
              <ul>
                {projects.map((p) =>
                  renderSpace({
                    k: `project:${p.id}`,
                    label: `${p.key} · ${p.name}`,
                    icon: <span className="size-2 shrink-0 rounded-[3px]" style={{ backgroundColor: p.color ?? "#6366f1" }} />,
                    canCreate: p.canCreate,
                    create: { scope: "project", projectId: p.id },
                  }),
                )}
              </ul>
            </section>
          )}

          {disciplines.length > 0 && (
            <section className="space-y-1">
              <p className="px-2 text-xs font-medium text-muted-foreground">{t("spaces.department")}</p>
              <ul>
                {disciplines.map((d) =>
                  renderSpace({
                    k: `department:${d.id}`,
                    label: d.name,
                    icon: <Layers className="size-3.5 shrink-0 text-muted-foreground" />,
                    canCreate: d.canCreate,
                    create: { scope: "department", departmentId: d.id },
                  }),
                )}
              </ul>
            </section>
          )}

          <section className="space-y-1">
            <p className="px-2 text-xs font-medium text-muted-foreground">{t("spaces.org")}</p>
            <ul>
              {renderSpace({ k: "org", label: t("orgSpace"), icon: <Library className="size-3.5 shrink-0 text-muted-foreground" />, canCreate: true, create: { scope: "org" } })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
