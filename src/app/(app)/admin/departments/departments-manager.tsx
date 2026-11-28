"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Building2,
  CornerDownRight,
  Layers,
  Library,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useAppData } from "@/components/app-data";
import { EmptyState } from "@/components/empty-state";
import { UserPicker } from "@/components/user-picker";
import { collectDescendantIds, flattenDepartmentTree } from "@/lib/department-tree";
import { DISCIPLINE_CODE_RE, formatDisciplineLabel, resolveDisciplineLabel, selectableDisciplines } from "@/lib/doc-engineering";
import type { DepartmentDTO } from "@/server/services/departments";
import type { DisciplineDTO } from "@/server/services/disciplines";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

const NONE = "__none__";
const ALL = "__all__";

export function DepartmentsManager({
  tab,
  departments,
  disciplines,
}: {
  tab: "departments" | "disciplines";
  departments: DepartmentDTO[];
  disciplines: DisciplineDTO[];
}) {
  const t = useTranslations("departments");
  const [activeTab, setActiveTab] = useState<"departments" | "disciplines">(tab);

  return (
    <Tabs
      value={activeTab}
      onValueChange={(v) => {
        const next = v === "disciplines" ? "disciplines" : "departments";
        setActiveTab(next);
        window.history.replaceState(null, "", `?tab=${next}`);
      }}
    >
      <TabsList className="max-w-full overflow-x-auto">
        <TabsTrigger value="departments">
          {t("tabs.departments")} ({departments.length})
        </TabsTrigger>
        <TabsTrigger value="disciplines">
          {t("tabs.disciplines")} ({disciplines.length})
        </TabsTrigger>
      </TabsList>

      <TabsContent value="departments" className="pt-4">
        <DepartmentsTab departments={departments} disciplines={disciplines} />
      </TabsContent>

      <TabsContent value="disciplines" className="pt-4">
        <DisciplinesTab disciplines={disciplines} />
      </TabsContent>
    </Tabs>
  );
}

function DepartmentsTab({
  departments,
  disciplines,
}: {
  departments: DepartmentDTO[];
  disciplines: DisciplineDTO[];
}) {
  const t = useTranslations("departments");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const apiError = useApiError();

  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "discipline" | "general">("all");
  const [dialog, setDialog] = useState<{ dept: DepartmentDTO | null; parentId: number | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DepartmentDTO | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [initPending, setInitPending] = useState(false);

  const tree = useMemo(() => flattenDepartmentTree(departments), [departments]);
  const discByCode = useMemo(() => new Map(disciplines.map((d) => [d.code, d])), [disciplines]);

  const siblingsByParent = useMemo(() => {
    const ids = new Set(departments.map((d) => d.id));
    const map = new Map<number | null, DepartmentDTO[]>();
    for (const d of departments) {
      const p = d.parentId != null && ids.has(d.parentId) ? d.parentId : null;
      const arr = map.get(p) ?? [];
      arr.push(d);
      map.set(p, arr);
    }
    return map;
  }, [departments]);

  const isFiltered = q.trim() !== "" || typeFilter !== "all";
  const filteredTree = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return tree.filter((d) => {
      if (typeFilter === "discipline" && !d.code) return false;
      if (typeFilter === "general" && !!d.code) return false;
      if (!needle) return true;
      const discLabel = d.code ? resolveDisciplineLabel(d.code, disciplines, locale).toLowerCase() : "";
      return (
        d.name.toLowerCase().includes(needle) ||
        d.path.toLowerCase().includes(needle) ||
        (d.description ?? "").toLowerCase().includes(needle) ||
        (d.code ?? "").toLowerCase().includes(needle) ||
        discLabel.includes(needle)
      );
    });
  }, [tree, q, typeFilter, disciplines, locale]);

  async function initDisciplines() {
    setInitPending(true);
    try {
      const res = await api<{ created: number; skipped: number }>("/departments/init-disciplines", { method: "POST" });
      toast.success(t("initDisciplinesDone", { created: res.created, skipped: res.skipped }));
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setInitPending(false);
    }
  }

  async function moveSibling(dept: DepartmentDTO, dir: -1 | 1) {
    const ids = new Set(departments.map((x) => x.id));
    const parentKey = dept.parentId != null && ids.has(dept.parentId) ? dept.parentId : null;
    const siblings = siblingsByParent.get(parentKey) ?? [];
    const idx = siblings.findIndex((x) => x.id === dept.id);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= siblings.length) return;
    const reordered = siblings.map((x) => x.id);
    [reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]];
    try {
      await api("/departments/reorder", { body: { ids: reordered } });
      router.refresh();
    } catch (err) {
      apiError.show(err);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/departments/${deleteTarget.id}`, { method: "DELETE" });
      toast.success(t("deleted"));
      setDeleteTarget(null);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="h-8 pl-8"
          />
        </div>
        <Select value={typeFilter === "all" ? ALL : typeFilter} onValueChange={(v) => setTypeFilter(v === ALL ? "all" : (v as "discipline" | "general"))}>
          <SelectTrigger size="sm" className="h-8 sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t("filter.all")}</SelectItem>
            <SelectItem value="discipline">{t("filter.discipline")}</SelectItem>
            <SelectItem value="general">{t("filter.general")}</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <Button variant="outline" onClick={() => void initDisciplines()} disabled={initPending}>
            {initPending ? <Loader2 className="animate-spin" /> : <Layers />}
            {t("initDisciplines")}
          </Button>
          <Button onClick={() => setDialog({ dept: null, parentId: null })}>
            <Plus />
            {t("new")}
          </Button>
        </div>
      </div>

      {filteredTree.length === 0 ? (
        <EmptyState icon={Building2} description={isFiltered ? t("emptySearch") : t("empty")} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {filteredTree.map((d) => {
            const ids = new Set(departments.map((x) => x.id));
            const parentKey = d.parentId != null && ids.has(d.parentId) ? d.parentId : null;
            const siblings = siblingsByParent.get(parentKey) ?? [];
            const siblingIdx = siblings.findIndex((x) => x.id === d.id);
            const disc = d.code ? discByCode.get(d.code) : undefined;
            const discLabel = d.code ? resolveDisciplineLabel(d.code, disciplines, locale) : null;

            return (
              <li
                key={d.id}
                className="flex items-center gap-2.5 py-3 pr-3"
                style={{ paddingLeft: `${12 + (isFiltered ? 0 : d.depth * 24)}px` }}
              >
                <div className="flex shrink-0 flex-col">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="size-5"
                    disabled={isFiltered || siblingIdx <= 0}
                    onClick={() => void moveSibling(d, -1)}
                    aria-label={t("moveUp")}
                  >
                    <ArrowUp className="size-3" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="size-5"
                    disabled={isFiltered || siblingIdx < 0 || siblingIdx >= siblings.length - 1}
                    onClick={() => void moveSibling(d, 1)}
                    aria-label={t("moveDown")}
                  >
                    <ArrowDown className="size-3" />
                  </Button>
                </div>

                {!isFiltered && d.depth > 0 ? (
                  <CornerDownRight className="size-4 shrink-0 text-muted-foreground/60" />
                ) : (
                  <span
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-lg",
                      d.code ? "bg-primary/10 text-primary" : d.hasDocSpace ? "bg-agent/10 text-agent" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {d.code ? <Layers className="size-4" /> : d.hasDocSpace ? <Library className="size-4" /> : <Building2 className="size-4" />}
                  </span>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-sm font-medium">{isFiltered ? d.path : d.name}</p>
                    {d.code && discLabel && (
                      <span
                        className={cn(
                          "rounded border px-1.5 py-0.5 text-[10px] font-medium",
                          disc && !disc.isActive
                            ? "border-muted-foreground/30 bg-muted text-muted-foreground"
                            : "border-primary/25 bg-primary/8 text-primary",
                        )}
                      >
                        {discLabel}
                        {disc && !disc.isActive && ` (${t("inactiveBadge")})`}
                      </span>
                    )}
                    {d.hasDocSpace && (
                      <span className="rounded border border-agent/30 bg-agent/8 px-1.5 py-0.5 text-[10px] font-medium text-agent">
                        {d.code ? t("docSpaceBadge") : t("deptDocSpaceBadge")}
                      </span>
                    )}
                  </div>
                  <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                    <Link href={`/admin/users?department=${d.id}`} className="hover:text-foreground hover:underline">
                      {t("members", { count: d.memberCount })}
                    </Link>
                    <span>·</span>
                    {d.hasDocSpace || d.code || d.docCount > 0 ? (
                      <Link href={`/docs?space=department:${d.id}`} className="hover:text-foreground hover:underline">
                        {t("docsCount", { count: d.docCount })}
                      </Link>
                    ) : (
                      <span>{t("docsCount", { count: d.docCount })}</span>
                    )}
                    {d.leaderName && (
                      <>
                        <span>·</span>
                        <span className={cn(d.leaderIsActive === false && "text-muted-foreground/70")}>
                          {t("form.leader")}: {d.leaderName}
                          {d.leaderIsActive === false && ` (${t("leaderInactive")})`}
                        </span>
                      </>
                    )}
                    {d.description && (
                      <>
                        <span>·</span>
                        <span className="truncate">{d.description}</span>
                      </>
                    )}
                  </p>
                </div>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={tc("actions")}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setDialog({ dept: d, parentId: d.parentId })}>
                      <Pencil />
                      {tc("edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setDialog({ dept: null, parentId: d.id })}>
                      <Plus />
                      {t("addChild")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setDeleteTarget(d)}>
                      <Trash2 />
                      {tc("delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>
      )}

      {dialog && (
        <DepartmentDialog
          {...dialog}
          departments={departments}
          disciplines={disciplines}
          onClose={() => setDialog(null)}
        />
      )}

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && !deleting && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { name: deleteTarget?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && deleteTarget.docCount > 0
                ? t("deleteBlockedDocs", { count: deleteTarget.docCount })
                : t("deleteConfirm", { name: deleteTarget?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus disabled={deleting}>
              {tc("cancel")}
            </AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleting} onClick={() => void confirmDelete()}>
              {deleting && <Loader2 className="animate-spin" />}
              {tc("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function DepartmentDialog({
  dept,
  parentId,
  departments,
  disciplines,
  onClose,
}: {
  dept: DepartmentDTO | null;
  parentId: number | null;
  departments: DepartmentDTO[];
  disciplines: DisciplineDTO[];
  onClose: () => void;
}) {
  const t = useTranslations("departments");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { users } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const [pending, setPending] = useState(false);
  const [docSpaceTouched, setDocSpaceTouched] = useState(false);
  const [form, setForm] = useState({
    name: dept?.name ?? "",
    code: (dept?.code as string | null) ?? null,
    hasDocSpace: dept?.hasDocSpace ?? false,
    description: dept?.description ?? "",
    parentId: dept ? dept.parentId : parentId,
    leaderId: dept?.leaderId ?? null,
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const forbiddenParents = useMemo(
    () => (dept ? collectDescendantIds(departments, dept.id) : new Set<number>()),
    [departments, dept],
  );
  const parentOptions = useMemo(
    () => flattenDepartmentTree(departments).filter((d) => !forbiddenParents.has(d.id)),
    [departments, forbiddenParents],
  );
  const disciplineChoices = useMemo(
    () => selectableDisciplines(disciplines, form.code),
    [disciplines, form.code],
  );
  const duplicateCodeDepts = useMemo(
    () => (form.code ? departments.filter((d) => d.code === form.code && d.id !== dept?.id) : []),
    [departments, form.code, dept?.id],
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setPending(true);
    const body = {
      ...form,
      name: form.name.trim(),
      description: form.description.trim() || null,
    };
    try {
      if (dept) await api(`/departments/${dept.id}`, { method: "PATCH", body });
      else await api("/departments", { body });
      toast.success(dept ? t("form.updated") : t("form.created"));
      onClose();
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{dept ? t("form.editTitle") : t("form.createTitle")}</DialogTitle>
        </DialogHeader>
        <form id="dept-form" onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="df-name">{t("form.name")}</Label>
            <Input id="df-name" autoFocus value={form.name} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label>{t("form.disciplineCode")}</Label>
            <Select
              value={form.code ?? NONE}
              onValueChange={(v) => {
                const nextCode = v === NONE ? null : v;
                setForm((f) => ({
                  ...f,
                  code: nextCode,
                  hasDocSpace: nextCode && !docSpaceTouched ? true : f.hasDocSpace,
                }));
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("form.noDiscipline")}</SelectItem>
                {disciplineChoices.map((ds) => (
                  <SelectItem key={ds.code} value={ds.code}>
                    {formatDisciplineLabel(ds, locale)} ({ds.code})
                    {!ds.isActive && ` — ${t("inactiveBadge")}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {duplicateCodeDepts.length > 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                {t("form.duplicateDisciplineHint", { names: duplicateCodeDepts.map((d) => d.name).join("、") })}
              </p>
            )}
          </div>
          <div className="flex items-start justify-between gap-3 rounded-lg border bg-muted/35 px-3 py-2.5">
            <div className="space-y-0.5">
              <Label htmlFor="df-doc-space" className="text-sm font-medium">
                {t("form.hasDocSpace")}
              </Label>
              <p className="text-xs text-muted-foreground">{t("form.hasDocSpaceHint")}</p>
            </div>
            <Switch
              id="df-doc-space"
              checked={form.hasDocSpace}
              onCheckedChange={(checked) => {
                setDocSpaceTouched(true);
                set("hasDocSpace", checked);
              }}
            />
          </div>
          <div className="grid gap-2">
            <Label>{t("form.parent")}</Label>
            <Select value={form.parentId ? String(form.parentId) : NONE} onValueChange={(v) => set("parentId", v === NONE ? null : Number(v))}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("form.noParent")}</SelectItem>
                {parentOptions.map((d) => (
                  <SelectItem key={d.id} value={String(d.id)}>
                    {d.path}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label>{t("form.leader")}</Label>
            <UserPicker users={users} value={form.leaderId} onChange={(v) => set("leaderId", v)} placeholder={t("form.noLeader")} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="df-desc">{t("form.description")}</Label>
            <Textarea id="df-desc" rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="dept-form" disabled={pending || !form.name.trim()}>
            {pending && <Loader2 className="animate-spin" />}
            {dept ? tc("save") : tc("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DisciplinesTab({ disciplines }: { disciplines: DisciplineDTO[] }) {
  const t = useTranslations("departments.disciplinesTab");
  const td = useTranslations("departments");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const apiError = useApiError();

  const [edit, setEdit] = useState<{ item: DisciplineDTO | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DisciplineDTO | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function move(index: number, dir: -1 | 1) {
    const j = index + dir;
    if (j < 0 || j >= disciplines.length) return;
    const ids = disciplines.map((d) => d.id);
    [ids[index], ids[j]] = [ids[j], ids[index]];
    try {
      await api("/disciplines/reorder", { body: { ids } });
      router.refresh();
    } catch (err) {
      apiError.show(err);
    }
  }

  async function toggleActive(item: DisciplineDTO, next: boolean) {
    try {
      await api(`/disciplines/${item.id}`, { method: "PATCH", body: { isActive: next } });
      toast.success(next ? t("enabledToast") : t("disabledToast"));
      router.refresh();
    } catch (err) {
      apiError.show(err);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/disciplines/${deleteTarget.id}`, { method: "DELETE" });
      toast.success(t("deleted"));
      setDeleteTarget(null);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{t("hint")}</p>
        <Button onClick={() => setEdit({ item: null })}>
          <Plus />
          {t("new")}
        </Button>
      </div>

      {disciplines.length === 0 ? (
        <EmptyState icon={Layers} description={t("empty")} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {disciplines.map((d, i) => {
            const primary = formatDisciplineLabel(d, locale);
            const secondary = locale.toLowerCase().startsWith("en") ? d.name : d.nameEn;
            const hasRefs = d.departmentCount > 0 || d.docCount > 0;
            return (
              <li key={d.id} className={cn("flex items-center gap-3 px-3 py-3", !d.isActive && "opacity-65")}>
                <div className="flex shrink-0 flex-col">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="size-5"
                    disabled={i === 0}
                    onClick={() => void move(i, -1)}
                    aria-label={td("moveUp")}
                  >
                    <ArrowUp className="size-3" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="size-5"
                    disabled={i === disciplines.length - 1}
                    onClick={() => void move(i, 1)}
                    aria-label={td("moveDown")}
                  >
                    <ArrowDown className="size-3" />
                  </Button>
                </div>

                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Layers className="size-4" />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-medium">{primary}</p>
                    {secondary && secondary.trim() !== primary && (
                      <span className="text-xs text-muted-foreground">{secondary}</span>
                    )}
                    <span className="rounded border bg-muted/70 px-1.5 py-0.5 font-mono text-[11px] text-foreground/85">
                      {d.code}
                    </span>
                    {d.isSystem && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{t("builtIn")}</span>
                    )}
                    {!d.isActive && (
                      <span className="rounded border border-muted-foreground/30 bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {td("inactiveBadge")}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {t("usage", { deptCount: d.departmentCount, docCount: d.docCount })}
                    {d.description && ` · ${d.description}`}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Switch
                    checked={d.isActive}
                    onCheckedChange={(checked) => void toggleActive(d, checked)}
                    aria-label={t("toggleActive", { name: primary })}
                  />
                  <Button variant="ghost" size="icon-sm" aria-label={tc("edit")} onClick={() => setEdit({ item: d })}>
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={tc("delete")}
                    disabled={hasRefs}
                    title={hasRefs ? t("deleteBlockedHint") : tc("delete")}
                    onClick={() => setDeleteTarget(d)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {edit && <DisciplineDialog item={edit.item} onClose={() => setEdit(null)} />}

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && !deleting && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { name: deleteTarget?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteConfirm", { code: deleteTarget?.code ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus disabled={deleting}>
              {tc("cancel")}
            </AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleting} onClick={() => void confirmDelete()}>
              {deleting && <Loader2 className="animate-spin" />}
              {tc("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function DisciplineDialog({ item, onClose }: { item: DisciplineDTO | null; onClose: () => void }) {
  const t = useTranslations("departments.disciplinesTab");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();

  const [pending, setPending] = useState(false);
  const [name, setName] = useState(item?.name ?? "");
  const [nameEn, setNameEn] = useState(item?.nameEn ?? "");
  const [code, setCode] = useState(item?.code ?? "");
  const [codeTouched, setCodeTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [description, setDescription] = useState(item?.description ?? "");
  const [isActive, setIsActive] = useState(item?.isActive ?? true);

  const normalizedCode = code.trim().toLowerCase();
  const codeInvalid = !item && normalizedCode.length > 0 && !DISCIPLINE_CODE_RE.test(normalizedCode);
  const showCodeError = (codeTouched || submitted) && codeInvalid;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (!name.trim() || codeInvalid) return;
    setPending(true);
    try {
      if (item) {
        await api(`/disciplines/${item.id}`, {
          method: "PATCH",
          body: {
            name: name.trim(),
            nameEn: nameEn.trim() || null,
            description: description.trim() || null,
            isActive,
          },
        });
        toast.success(t("updated"));
      } else {
        await api("/disciplines", {
          body: {
            name: name.trim(),
            nameEn: nameEn.trim() || null,
            code: normalizedCode || undefined,
            description: description.trim() || null,
            isActive,
          },
        });
        toast.success(t("created"));
      }
      onClose();
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{item ? t("editTitle") : t("createTitle")}</DialogTitle>
        </DialogHeader>
        <form id="disc-form" onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="disc-name">{t("form.name")}</Label>
              <Input id="disc-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="disc-name-en">{t("form.nameEn")}</Label>
              <Input id="disc-name-en" value={nameEn} onChange={(e) => setNameEn(e.target.value)} maxLength={80} placeholder="e.g. Firefighting" />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="disc-code">{t("form.code")}</Label>
            <p id="disc-code-hint" className="text-xs text-muted-foreground">
              {item ? t("form.codeReadOnlyHint") : t("form.codeHint")}
            </p>
            <Input
              id="disc-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onBlur={() => setCodeTouched(true)}
              disabled={!!item}
              pattern="^[a-z][a-z0-9_]{0,31}$"
              placeholder="e.g. firefighting"
              className="font-mono"
              aria-invalid={showCodeError ? "true" : "false"}
              aria-describedby={showCodeError ? "disc-code-hint disc-code-error" : "disc-code-hint"}
            />
            {showCodeError && (
              <p id="disc-code-error" className="flex items-center gap-1 text-xs text-destructive">
                <AlertCircle className="size-3.5 shrink-0" />
                {t("form.codeInvalid")}
              </p>
            )}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="disc-desc">{t("form.description")}</Label>
            <Textarea id="disc-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div className="flex items-center justify-between rounded-lg border bg-muted/35 px-3 py-2">
            <Label htmlFor="disc-active" className="text-sm font-medium">
              {t("form.isActive")}
            </Label>
            <Switch id="disc-active" checked={isActive} onCheckedChange={setIsActive} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="disc-form" disabled={pending || !name.trim()}>
            {pending && <Loader2 className="animate-spin" />}
            {item ? tc("save") : tc("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
