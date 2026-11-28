"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Building2, CornerDownRight, Layers, Loader2, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { DOC_DISCIPLINES, type DocDiscipline } from "@/lib/doc-engineering";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAppData } from "@/components/app-data";
import { EmptyState } from "@/components/empty-state";
import { UserPicker } from "@/components/user-picker";
import type { DepartmentDTO } from "@/server/services/departments";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";

const NONE = "__none__";

type Node = DepartmentDTO & { depth: number };

function flattenTree(list: DepartmentDTO[]): Node[] {
  const children = new Map<number | null, DepartmentDTO[]>();
  const ids = new Set(list.map((d) => d.id));
  for (const d of list) {
    const parent = d.parentId != null && ids.has(d.parentId) ? d.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), d]);
  }
  const out: Node[] = [];
  const walk = (parent: number | null, depth: number) => {
    for (const d of children.get(parent) ?? []) {
      out.push({ ...d, depth });
      walk(d.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function DepartmentsManager({ departments }: { departments: DepartmentDTO[] }) {
  const t = useTranslations("departments");
  const td = useTranslations("docs.engineering.discipline");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const tree = useMemo(() => flattenTree(departments), [departments]);
  const [dialog, setDialog] = useState<{ dept: DepartmentDTO | null; parentId: number | null } | null>(null);
  const [initPending, setInitPending] = useState(false);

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

  async function remove(d: DepartmentDTO) {
    if (!window.confirm(t("deleteConfirm", { name: d.name }))) return;
    try {
      await api(`/departments/${d.id}`, { method: "DELETE" });
      toast.success(t("deleted"));
      router.refresh();
    } catch (err) {
      apiError.show(err);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={() => void initDisciplines()} disabled={initPending}>
          {initPending ? <Loader2 className="animate-spin" /> : <Layers />}
          {t("initDisciplines")}
        </Button>
        <Button onClick={() => setDialog({ dept: null, parentId: null })}>
          <Plus />
          {t("new")}
        </Button>
      </div>
      {tree.length === 0 ? (
        <EmptyState icon={Building2} description={t("empty")} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {tree.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-3 pr-3" style={{ paddingLeft: `${16 + d.depth * 24}px` }}>
              {d.depth > 0 ? (
                <CornerDownRight className="size-4 shrink-0 text-muted-foreground/60" />
              ) : (
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  {d.code ? <Layers className="size-4" /> : <Building2 className="size-4" />}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-medium">{d.name}</p>
                  {d.code && (DOC_DISCIPLINES as readonly string[]).includes(d.code) && (
                    <span className="rounded border border-primary/25 bg-primary/8 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                      {td(d.code as DocDiscipline)}
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {t("members", { count: d.memberCount })}
                  {d.leaderName && ` · ${t("form.leader")}: ${d.leaderName}`}
                  {d.description && ` · ${d.description}`}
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
                  <DropdownMenuItem variant="destructive" onSelect={() => remove(d)}>
                    <Trash2 />
                    {tc("delete")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      )}
      {dialog && <DepartmentDialog {...dialog} departments={departments} onClose={() => setDialog(null)} />}
    </div>
  );
}

function DepartmentDialog({
  dept,
  parentId,
  departments,
  onClose,
}: {
  dept: DepartmentDTO | null;
  parentId: number | null;
  departments: DepartmentDTO[];
  onClose: () => void;
}) {
  const t = useTranslations("departments");
  const td = useTranslations("docs.engineering.discipline");
  const tc = useTranslations("common");
  const { users } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({
    name: dept?.name ?? "",
    code: (dept?.code as DocDiscipline | null) ?? null,
    description: dept?.description ?? "",
    parentId: dept ? dept.parentId : parentId,
    leaderId: dept?.leaderId ?? null,
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const parentOptions = departments.filter((d) => d.id !== dept?.id);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setPending(true);
    const body = { ...form, name: form.name.trim(), description: form.description.trim() || null };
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
            <Select value={form.code ?? NONE} onValueChange={(v) => set("code", v === NONE ? null : (v as DocDiscipline))}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("form.noDiscipline")}</SelectItem>
                {DOC_DISCIPLINES.map((ds) => (
                  <SelectItem key={ds} value={ds}>
                    {td(ds)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
                    {d.name}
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
