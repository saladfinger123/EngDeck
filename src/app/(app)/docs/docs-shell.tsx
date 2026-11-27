"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Building2, ChevronRight, Clock, Eye, FileText, History, Library, PanelLeft, Plus, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { CreateDocDialog, type CreateDocDefaults } from "@/components/docs/create-doc-dialog";
import { ancestorIds, indexTree, type TreeData } from "@/components/docs/tree";
import type { DocTreeNode } from "@/server/services/docs";
import { cn } from "@/lib/utils";

type Ctx = { data: TreeData; openCreate: (d?: CreateDocDefaults) => void; openTree: () => void };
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
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
  }
  const openCreate = useCallback((defaults?: CreateDocDefaults) => setCreate((s) => ({ open: true, defaults, nonce: s.nonce + 1 })), []);
  const openTree = useCallback(() => setMobileOpen(true), []);
  const ctx = useMemo(() => ({ data, openCreate, openTree }), [data, openCreate, openTree]);

  return (
    <DocsCtx.Provider value={ctx}>
      <div className="flex min-h-[calc(100svh-3.5rem)]">
        <aside className="vx-atmosphere sticky top-14 hidden h-[calc(100svh-3.5rem)] w-64 shrink-0 border-e border-sidebar-border bg-sidebar/50 md:block">
          <div className="vx-atmosphere-layer opacity-50" aria-hidden />
          <div className="relative z-10 h-full">
            <DocTree />
          </div>
        </aside>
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
  const { openTree } = useDocs();
  return (
    <Button variant="outline" size="sm" className="md:hidden" onClick={openTree}>
      <PanelLeft />
      {t("openTree")}
    </Button>
  );
}

function DocTree() {
  const t = useTranslations("docs");
  const { data, openCreate } = useDocs();
  const pathname = usePathname();
  const params = useSearchParams();
  const activeId = Number(pathname.match(/^\/docs\/(\d+)/)?.[1] ?? 0);
  const index = useMemo(() => indexTree(data.nodes), [data.nodes]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const active = activeId ? index.byId.get(activeId) : undefined;
  const autoOpen = useMemo(() => {
    const s = new Set<string>(["org"]);
    if (!active) return s;
    s.add(active.scope === "org" ? "org" : active.scope === "department" ? `department:${active.departmentId}` : `project:${active.projectId}`);
    ancestorIds(index.byId, active.id).forEach((id) => s.add(`doc:${id}`));
    return s;
  }, [active, index]);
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
    { view: "recent", icon: History },
    { view: "favorites", icon: Star },
    { view: "following", icon: Eye },
    { view: "visited", icon: Clock },
  ] as const;

  const departments = data.spaces.departments.filter((d) => d.canCreate || index.roots.has(`department:${d.id}`));
  const projects = data.spaces.projects.filter((p) => (p.status === "active" && p.canCreate) || index.roots.has(`project:${p.id}`));

  const renderNodes = (list: DocTreeNode[], depth: number, canCreate: boolean): React.ReactNode =>
    list.map((n) => {
      const kids = index.byParent.get(n.id) ?? [];
      const k = `doc:${n.id}`;
      const open = isOpen(k);
      return (
        <li key={n.id}>
          <div
            className={cn(
              "group flex min-h-7 items-center gap-1 rounded-md pe-1 text-sm transition-colors",
              n.id === activeId ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60",
            )}
            style={{ paddingInlineStart: 4 + depth * 14 }}
          >
            <button
              type="button"
              onClick={() => toggle(k)}
              className={cn("flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted", !kids.length && "invisible")}
              aria-label={n.title}
              aria-expanded={open}
            >
              <ChevronRight className={cn("size-3.5 transition-transform duration-[var(--vx-duration-feedback)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none", open && "rotate-90")} />
            </button>
            <Link
              href={`/docs/${n.id}`}
              aria-current={n.id === activeId ? "page" : undefined}
              className="flex min-w-0 flex-1 items-center gap-1.5"
            >
              <FileText className={cn("size-3.5 shrink-0", n.id === activeId ? "text-primary" : "opacity-60")} />
              <span className="truncate">{n.title}</span>
            </Link>
            {canCreate && (
              <button
                type="button"
                onClick={() => openCreate({ scope: n.scope, departmentId: n.departmentId, projectId: n.projectId, parentId: n.id })}
                className="flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-muted focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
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
      <li key={k}>
        <div className="group flex min-h-7 items-center gap-1 rounded-md pe-1 text-sm text-sidebar-foreground hover:bg-sidebar-accent/60">
          <button type="button" onClick={() => toggle(k)} className="flex min-w-0 flex-1 items-center gap-1.5 ps-1 text-start" aria-expanded={open}>
            <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform duration-[var(--vx-duration-feedback)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none", open && "rotate-90")} />
            {icon}
            <span className="truncate font-medium">{label}</span>
            {roots.length > 0 && <span className="text-xs text-muted-foreground tabular">{roots.length}</span>}
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={() => openCreate(create)}
              className="flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-muted focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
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
        <Link href="/docs" className="flex items-center gap-2 text-sm font-semibold">
          <Library className="size-4 text-primary" />
          {t("title")}
        </Link>
        <Button size="icon-sm" variant="ghost" onClick={() => openCreate()} aria-label={t("new")} title={t("new")}>
          <Plus />
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1 overscroll-contain [&_[data-slot=scroll-area-viewport]]:overscroll-contain">
        <div className="space-y-5 px-2 pb-6">
          <nav className="space-y-0.5">
            {quick.map((q) => (
              <Link
                key={q.view}
                href={q.view === "recent" ? "/docs" : `/docs?view=${q.view}`}
                aria-current={view === q.view ? "page" : undefined}
                className={cn(
                  "flex min-h-7 items-center gap-2 rounded-md px-2 text-sm transition-colors",
                  view === q.view ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60",
                )}
              >
                <q.icon className={cn("size-3.5", view === q.view ? "text-primary" : "opacity-70")} />
                {t(`views.${q.view}`)}
              </Link>
            ))}
          </nav>
          <section className="space-y-1">
            <p className="px-2 text-xs font-medium text-muted-foreground">{t("spaces.org")}</p>
            <ul>
              {renderSpace({ k: "org", label: t("orgSpace"), icon: <Library className="size-3.5 shrink-0 text-muted-foreground" />, canCreate: true, create: { scope: "org" } })}
            </ul>
          </section>
          {departments.length > 0 && (
            <section className="space-y-1">
              <p className="px-2 text-xs font-medium text-muted-foreground">{t("spaces.department")}</p>
              <ul>
                {departments.map((d) =>
                  renderSpace({
                    k: `department:${d.id}`,
                    label: d.name,
                    icon: <Building2 className="size-3.5 shrink-0 text-muted-foreground" />,
                    canCreate: d.canCreate,
                    create: { scope: "department", departmentId: d.id },
                  }),
                )}
              </ul>
            </section>
          )}
          {projects.length > 0 && (
            <section className="space-y-1">
              <p className="px-2 text-xs font-medium text-muted-foreground">{t("spaces.project")}</p>
              <ul>
                {projects.map((p) =>
                  renderSpace({
                    k: `project:${p.id}`,
                    label: p.name,
                    icon: <span className="size-2 shrink-0 rounded-[3px]" style={{ backgroundColor: p.color ?? "#6366f1" }} />,
                    canCreate: p.canCreate,
                    create: { scope: "project", projectId: p.id },
                  }),
                )}
              </ul>
            </section>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
