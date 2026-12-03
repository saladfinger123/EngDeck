"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Archive, ArchiveRestore, Building2, Layers, Loader2, Pencil, Play, Plus, Repeat, Trash2 } from "lucide-react";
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useAppData } from "@/components/app-data";
import { DocDisciplineBadge } from "@/components/docs/doc-badges";
import { ProjectAppearancePicker } from "@/components/project-badge";
import { formatDisciplineLabel, selectableDisciplines } from "@/lib/doc-engineering";
import { normalizeProjectIcon, type ProjectIconKey } from "@/lib/project-appearance";
import { UserPicker } from "@/components/user-picker";
import type { TaskTemplateItem, TaskTemplateRecurrence } from "@/db/schema";
import type { ExternalPartyDTO } from "@/server/services/external-parties";
import type { ProjectDTO } from "@/server/services/projects";
import type { ApplyTemplateResult, TaskTemplateDTO } from "@/server/services/task-templates";
import { api } from "@/lib/api-client";
import { PROJECT_COLORS } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

const NONE = "__none__";

export function ProjectSettings({ project }: { project: ProjectDTO }) {
  const t = useTranslations("projects");
  const tc = useTranslations("common");
  const { users, me } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const archived = project.status === "archived";
  const canManageOwnership = me.role === "super_admin" || project.owner?.id === me.id;
  const [form, setForm] = useState({
    name: project.name,
    description: project.description ?? "",
    color: project.color ?? PROJECT_COLORS[0],
    icon: normalizeProjectIcon(project.icon) as ProjectIconKey | null,
    ownerId: project.owner?.id ?? null,
    startDate: project.startDate ?? "",
    endDate: project.endDate ?? "",
    waitingWarnDays: String(project.waitingWarnDays ?? 5),
    waitingEscalateDays: String(project.waitingEscalateDays ?? 10),
    weekStartDay: String(project.weekStartDay === 0 ? 0 : 1),
    requireReviewerOnReview: Boolean(project.workflowRules?.requireReviewerOnReview),
    requireEvidenceOnReview: Boolean(project.workflowRules?.requireEvidenceOnReview),
  });
  const [pending, setPending] = useState<string | null>(null);
  const [confirmKey, setConfirmKey] = useState("");
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const dateError = !!form.startDate && !!form.endDate && form.startDate > form.endDate;
  const warnNum = Number(form.waitingWarnDays);
  const escNum = Number(form.waitingEscalateDays);
  const slaError =
    !Number.isInteger(warnNum) ||
    !Number.isInteger(escNum) ||
    warnNum < 1 ||
    warnNum > 365 ||
    escNum < 1 ||
    escNum > 365 ||
    warnNum > escNum;

  async function run(kind: string, fn: () => Promise<unknown>, success: string, after?: () => void) {
    setPending(kind);
    try {
      await fn();
      toast.success(success);
      if (after) after();
      else router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="max-w-2xl space-y-8">
      <form
        className="space-y-4 rounded-xl border bg-card p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!form.name.trim() || dateError || slaError) return;
          void run(
            "save",
            () =>
              api(`/projects/${project.key}`, {
                method: "PATCH",
                body: {
                  name: form.name.trim(),
                  description: form.description.trim() || null,
                  color: form.color,
                  icon: form.icon,
                  ownerId: canManageOwnership ? (form.ownerId ?? undefined) : undefined,
                  startDate: form.startDate || null,
                  endDate: form.endDate || null,
                  waitingWarnDays: warnNum,
                  waitingEscalateDays: escNum,
                  weekStartDay: form.weekStartDay === "0" ? 0 : 1,
                  workflowRules: {
                    ...(project.workflowRules ?? {}),
                    requireReviewerOnReview: form.requireReviewerOnReview,
                    requireEvidenceOnReview: form.requireEvidenceOnReview,
                  },
                },
              }),
            tc("saved"),
          );
        }}
      >
        <h2 className="font-medium">{t("form.editTitle")}</h2>
        <fieldset disabled={archived} className="space-y-4 disabled:opacity-60">
          <div className="grid gap-2">
            <Label htmlFor="ps-name">{t("form.name")}</Label>
            <Input id="ps-name" value={form.name} onChange={(e) => set("name", e.target.value)} aria-invalid={!form.name.trim()} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ps-desc">{t("form.description")}</Label>
            <Textarea id="ps-desc" rows={4} value={form.description} onChange={(e) => set("description", e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label>{t("form.appearance")}</Label>
            <ProjectAppearancePicker
              projectKey={project.key}
              projectName={form.name.trim() || project.name}
              value={{ color: form.color, icon: form.icon }}
              onChange={(next) => setForm((f) => ({ ...f, color: next.color, icon: next.icon }))}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-2">
              <Label>{t("form.owner")}</Label>
              <UserPicker
                users={users}
                value={form.ownerId}
                onChange={(v) => set("ownerId", v)}
                allowNone={false}
                disabled={archived || !canManageOwnership}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="ps-start">{t("form.startDate")}</Label>
              <Input id="ps-start" type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="ps-end">{t("form.endDate")}</Label>
              <Input id="ps-end" type="date" value={form.endDate} aria-invalid={dateError} onChange={(e) => set("endDate", e.target.value)} />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border bg-muted/25 p-3">
            <p className="text-xs font-medium text-foreground">{t("form.slaTitle")}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="ps-warn-days" className="text-xs">{t("form.waitingWarnDays")}</Label>
                <Input
                  id="ps-warn-days"
                  type="number"
                  min={1}
                  max={365}
                  value={form.waitingWarnDays}
                  aria-invalid={slaError}
                  onChange={(e) => set("waitingWarnDays", e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ps-escalate-days" className="text-xs">{t("form.waitingEscalateDays")}</Label>
                <Input
                  id="ps-escalate-days"
                  type="number"
                  min={1}
                  max={365}
                  value={form.waitingEscalateDays}
                  aria-invalid={slaError}
                  onChange={(e) => set("waitingEscalateDays", e.target.value)}
                />
              </div>
            </div>
            <p className={cn("text-xs", slaError ? "text-destructive" : "text-muted-foreground")}>
              {slaError ? t("form.slaError") : t("form.slaHint")}
            </p>
          </div>

          <div className="space-y-3 rounded-lg border bg-muted/25 p-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ps-week-start" className="text-xs font-medium">{t("form.weekStartDay")}</Label>
              <Select value={form.weekStartDay} onValueChange={(v) => set("weekStartDay", v)}>
                <SelectTrigger id="ps-week-start" className="w-full sm:w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">{t("form.weekStartMonday")}</SelectItem>
                  <SelectItem value="0">{t("form.weekStartSunday")}</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t("form.weekStartHint")}</p>
            </div>

            <div className="space-y-2 border-t pt-3">
              <p className="text-xs font-medium text-foreground">{t("form.workflowRulesTitle")}</p>
              <div className="flex items-center justify-between gap-3 rounded-md border bg-card px-3 py-2">
                <div className="space-y-0.5">
                  <Label htmlFor="ps-gate-reviewer" className="text-xs font-medium">{t("form.requireReviewerOnReview")}</Label>
                  <p className="text-[11px] text-muted-foreground">{t("form.requireReviewerHint")}</p>
                </div>
                <Switch
                  id="ps-gate-reviewer"
                  checked={form.requireReviewerOnReview}
                  onCheckedChange={(v) => set("requireReviewerOnReview", v)}
                />
              </div>
              <div className="flex items-center justify-between gap-3 rounded-md border bg-card px-3 py-2">
                <div className="space-y-0.5">
                  <Label htmlFor="ps-gate-evidence" className="text-xs font-medium">{t("form.requireEvidenceOnReview")}</Label>
                  <p className="text-[11px] text-muted-foreground">{t("form.requireEvidenceHint")}</p>
                </div>
                <Switch
                  id="ps-gate-evidence"
                  checked={form.requireEvidenceOnReview}
                  onCheckedChange={(v) => set("requireEvidenceOnReview", v)}
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={pending === "save" || dateError || slaError || !form.name.trim()}>
              {pending === "save" && <Loader2 className="animate-spin" />}
              {tc("save")}
            </Button>
          </div>
        </fieldset>
      </form>

      <ExternalPartiesSection project={project} archived={archived} isSuperAdmin={me.role === "super_admin"} />

      <TaskTemplatesSection project={project} archived={archived} isSuperAdmin={me.role === "super_admin"} />

      <section className="space-y-3">
        <h2 className="font-medium text-destructive">{t("danger.title")}</h2>
        <div className="divide-y rounded-xl border border-destructive/30">
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium">{archived ? t("danger.restore") : t("danger.archive")}</p>
              <p className="text-sm text-muted-foreground">{archived ? t("danger.restoreBody") : t("danger.archiveBody")}</p>
            </div>
            {archived ? (
              <Button
                variant="outline"
                disabled={!!pending}
                onClick={() => run("restore", () => api(`/projects/${project.key}/restore`, { method: "POST" }), t("danger.restored"))}
              >
                <ArchiveRestore />
                {t("danger.restore")}
              </Button>
            ) : (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline">
                    <Archive />
                    {t("danger.archive")}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("danger.archiveConfirm", { name: project.name })}</AlertDialogTitle>
                    <AlertDialogDescription>{t("danger.archiveBody")}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => run("archive", () => api(`/projects/${project.key}/archive`, { method: "POST" }), t("danger.archived"))}
                    >
                      {t("danger.archive")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
          {canManageOwnership && (
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium">{t("danger.delete")}</p>
              <p className="text-sm text-muted-foreground">{archived ? t("danger.deleteBody") : t("danger.deleteNeedsArchive")}</p>
            </div>
            <AlertDialog onOpenChange={() => setConfirmKey("")}>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" disabled={!archived}>
                  <Trash2 />
                  {t("danger.delete")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("danger.delete")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("danger.deleteBody")}</AlertDialogDescription>
                </AlertDialogHeader>
                <div className="grid gap-2">
                  <Label htmlFor="confirm-key">{t("danger.deleteConfirm", { key: project.key })}</Label>
                  <Input id="confirm-key" value={confirmKey} onChange={(e) => setConfirmKey(e.target.value)} className="font-mono" />
                </div>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    disabled={confirmKey !== project.key || !!pending}
                    onClick={() =>
                      run("delete", () => api(`/projects/${project.key}`, { method: "DELETE" }), t("danger.deleted"), () => {
                        router.replace("/projects");
                        router.refresh();
                      })
                    }
                  >
                    {t("danger.delete")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
          )}
        </div>
      </section>
    </div>
  );
}

type PartyFormState = {
  name: string;
  shortCode: string;
  company: string;
  discipline: string | null;
  contactName: string;
  email: string;
  phone: string;
  notes: string;
  isActive: boolean;
  isGlobal: boolean;
};

const EMPTY_PARTY: PartyFormState = {
  name: "",
  shortCode: "",
  company: "",
  discipline: null,
  contactName: "",
  email: "",
  phone: "",
  notes: "",
  isActive: true,
  isGlobal: false,
};

function ExternalPartiesSection({
  project,
  archived,
  isSuperAdmin,
}: {
  project: ProjectDTO;
  archived: boolean;
  isSuperAdmin: boolean;
}) {
  const t = useTranslations("externalParties");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { meta } = useAppData();
  const apiError = useApiError();

  const [parties, setParties] = useState<ExternalPartyDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ExternalPartyDTO | null>(null);
  const [form, setForm] = useState<PartyFormState>(EMPTY_PARTY);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExternalPartyDTO | null>(null);
  const [deleting, setDeleting] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api<ExternalPartyDTO[]>(
        `/external-parties?project=${encodeURIComponent(project.key)}&includeGlobal=true&includeInactive=true`,
      );
      setParties(list);
    } catch {
      // Ignore if unauthorized
    } finally {
      setLoading(false);
    }
  }, [project.key]);

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    api<ExternalPartyDTO[]>(
      `/external-parties?project=${encodeURIComponent(project.key)}&includeGlobal=true&includeInactive=true`,
      { signal: ctrl.signal },
    )
      .then((list) => {
        if (active) {
          setParties(list);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active && !ctrl.signal.aborted) setLoading(false);
      });
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [project.key]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_PARTY);
    setDialogOpen(true);
  }

  function openEdit(party: ExternalPartyDTO) {
    setEditing(party);
    setForm({
      name: party.name,
      shortCode: party.shortCode ?? "",
      company: party.company ?? "",
      discipline: party.discipline ?? null,
      contactName: party.contactName ?? "",
      email: party.email ?? "",
      phone: party.phone ?? "",
      notes: party.notes ?? "",
      isActive: party.isActive,
      isGlobal: party.projectId === null,
    });
    setDialogOpen(true);
  }

  async function saveParty(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || saving) return;
    setSaving(true);
    try {
      const body = {
        name: form.name.trim(),
        shortCode: form.shortCode.trim() || null,
        company: form.company.trim() || null,
        discipline: form.discipline,
        contactName: form.contactName.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        notes: form.notes.trim() || null,
        isActive: form.isActive,
      };
      if (editing) {
        await api(`/external-parties/${editing.id}`, { method: "PATCH", body });
        toast.success(t("updated"));
      } else {
        await api("/external-parties", {
          method: "POST",
          body: {
            ...body,
            projectId: isSuperAdmin && form.isGlobal ? null : project.id,
          },
        });
        toast.success(t("created"));
      }
      setDialogOpen(false);
      await reload();
    } catch (err) {
      apiError.show(err);
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api(`/external-parties/${deleteTarget.id}`, { method: "DELETE" });
      toast.success(t("deleted"));
      setDeleteTarget(null);
      await reload();
    } catch (err) {
      apiError.show(err);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-medium">
            <Building2 className="size-4 text-muted-foreground" />
            {t("title")}
          </h2>
          <p className="text-xs text-muted-foreground">{t("subtitle")}</p>
        </div>
        {!archived && (
          <Button type="button" size="sm" variant="outline" onClick={openCreate}>
            <Plus className="size-4" />
            {t("add")}
          </Button>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {tc("loading")}
        </div>
      ) : parties.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {parties.map((p) => {
            const canWrite = !archived && (p.projectId !== null || isSuperAdmin);
            return (
              <li key={p.id} className={cn("flex flex-wrap items-center justify-between gap-3 px-3 py-2.5", !p.isActive && "opacity-60")}>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {p.shortCode && (
                      <span className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium">
                        {p.shortCode}
                      </span>
                    )}
                    <span className="truncate text-sm font-medium">{p.name}</span>
                    {p.discipline && <DocDisciplineBadge discipline={p.discipline} />}
                    <span className="rounded border bg-muted/50 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {p.projectId === null ? t("scopeGlobal") : t("scopeProject")}
                    </span>
                    {!p.isActive && (
                      <span className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {t("inactive")}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {[p.company, p.contactName, p.email, p.phone].filter(Boolean).join(" · ") || "—"}
                  </p>
                </div>
                {canWrite && (
                  <div className="flex items-center gap-1">
                    <Button type="button" size="icon-xs" variant="ghost" aria-label={tc("edit")} onClick={() => openEdit(p)}>
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      aria-label={tc("delete")}
                      onClick={() => setDeleteTarget(p)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? t("editTitle") : t("createTitle")}</DialogTitle>
            <DialogDescription>{t("formDescription")}</DialogDescription>
          </DialogHeader>
          <form id="external-party-form" onSubmit={saveParty} className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="ep-name">{t("fields.name")}</Label>
                <Input id="ep-name" value={form.name} maxLength={120} required onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ep-code">{t("fields.shortCode")}</Label>
                <Input id="ep-code" value={form.shortCode} maxLength={40} placeholder="e.g. ARAMCO" className="font-mono" onChange={(e) => setForm((f) => ({ ...f, shortCode: e.target.value }))} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ep-company">{t("fields.company")}</Label>
                <Input id="ep-company" value={form.company} maxLength={160} onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))} />
              </div>
              <div className="grid gap-1.5">
                <Label>{t("fields.discipline")}</Label>
                <Select value={form.discipline ?? NONE} onValueChange={(v) => setForm((f) => ({ ...f, discipline: v === NONE ? null : v }))}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={tc("none")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{tc("none")}</SelectItem>
                    {selectableDisciplines(meta.disciplines, form.discipline).map((d) => (
                      <SelectItem key={d.code} value={d.code}>{formatDisciplineLabel(d, locale)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ep-contact">{t("fields.contactName")}</Label>
                <Input id="ep-contact" value={form.contactName} maxLength={120} onChange={(e) => setForm((f) => ({ ...f, contactName: e.target.value }))} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ep-email">{t("fields.email")}</Label>
                <Input id="ep-email" type="email" value={form.email} maxLength={255} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="ep-phone">{t("fields.phone")}</Label>
                <Input id="ep-phone" value={form.phone} maxLength={40} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ep-notes">{t("fields.notes")}</Label>
              <Textarea id="ep-notes" rows={2} value={form.notes} maxLength={2000} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
            </div>
            {!editing && isSuperAdmin && (
              <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/25 px-3 py-2">
                <div className="space-y-0.5">
                  <Label htmlFor="ep-global" className="text-xs font-medium">{t("fields.isGlobal")}</Label>
                  <p className="text-[11px] text-muted-foreground">{t("fields.isGlobalHint")}</p>
                </div>
                <Switch id="ep-global" checked={form.isGlobal} onCheckedChange={(v) => setForm((f) => ({ ...f, isGlobal: v }))} />
              </div>
            )}
            {editing && (
              <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/25 px-3 py-2">
                <Label htmlFor="ep-active" className="text-xs font-medium">{t("fields.isActive")}</Label>
                <Switch id="ep-active" checked={form.isActive} onCheckedChange={(v) => setForm((f) => ({ ...f, isActive: v }))} />
              </div>
            )}
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>{tc("cancel")}</Button>
            <Button type="submit" form="external-party-form" disabled={saving || !form.name.trim()}>
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              {tc("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteTarget !== null} onOpenChange={(o) => !o && !deleting && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { name: deleteTarget?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleting} onClick={(e) => { e.preventDefault(); void confirmDelete(); }}>
              {deleting && <Loader2 className="size-3.5 animate-spin" />}
              {tc("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}


type WbsDraftItem = {
  tempId: string;
  parentTempId: string;
  title: string;
  discipline: string;
  startOffsetDays: string;
  dueOffsetDays: string;
  estimateHours: string;
};

const todayYmd = () => new Date().toISOString().slice(0, 10);

function newDraftItem(idx: number): WbsDraftItem {
  return {
    tempId: `item-${idx}`,
    parentTempId: NONE,
    title: "",
    discipline: NONE,
    startOffsetDays: "0",
    dueOffsetDays: "3",
    estimateHours: "",
  };
}

function TaskTemplatesSection({
  project,
  archived,
  isSuperAdmin,
}: {
  project: ProjectDTO;
  archived: boolean;
  isSuperAdmin: boolean;
}) {
  const t = useTranslations("projects.templates");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const { meta, users } = useAppData();
  const apiError = useApiError();

  const [templates, setTemplates] = useState<TaskTemplateDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TaskTemplateDTO | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [applyTarget, setApplyTarget] = useState<TaskTemplateDTO | null>(null);
  const [applyBaseDate, setApplyBaseDate] = useState(todayYmd);
  const [applyAssigneeId, setApplyAssigneeId] = useState<number | null>(null);
  const [applying, setApplying] = useState(false);

  const [tplName, setTplName] = useState("");
  const [tplDesc, setTplDesc] = useState("");
  const [tplDiscipline, setTplDiscipline] = useState<string>(NONE);
  const [tplGlobal, setTplGlobal] = useState(false);
  const [tplItems, setTplItems] = useState<WbsDraftItem[]>(() => [newDraftItem(1)]);
  const [recEnabled, setRecEnabled] = useState(false);
  const [recFreq, setRecFreq] = useState<"daily" | "weekly" | "monthly">("weekly");
  const [recInterval, setRecInterval] = useState("1");
  const [recNextRunDate, setRecNextRunDate] = useState(todayYmd);
  const [recAssigneeId, setRecAssigneeId] = useState<number | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api<TaskTemplateDTO[]>(
        `/task-templates?project=${encodeURIComponent(project.key)}&includeOrg=true`,
      );
      setTemplates(list);
    } catch {
      // Ignore if unauthorized
    } finally {
      setLoading(false);
    }
  }, [project.key]);

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    api<TaskTemplateDTO[]>(
      `/task-templates?project=${encodeURIComponent(project.key)}&includeOrg=true`,
      { signal: ctrl.signal },
    )
      .then((list) => {
        if (active) {
          setTemplates(list);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active && !ctrl.signal.aborted) setLoading(false);
      });
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [project.key]);

  function openCreate() {
    setTplName("");
    setTplDesc("");
    setTplDiscipline(NONE);
    setTplGlobal(false);
    setTplItems([newDraftItem(1)]);
    setRecEnabled(false);
    setRecFreq("weekly");
    setRecInterval("1");
    setRecNextRunDate(todayYmd());
    setRecAssigneeId(null);
    setCreateOpen(true);
  }

  function addItemRow() {
    setTplItems((prev) => {
      let n = prev.length + 1;
      const used = new Set(prev.map((x) => x.tempId));
      while (used.has(`item-${n}`)) n++;
      return [...prev, newDraftItem(n)];
    });
  }

  function updateItemRow(idx: number, patch: Partial<WbsDraftItem>) {
    setTplItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  function removeItemRow(idx: number) {
    setTplItems((prev) => {
      if (prev.length <= 1) return prev;
      const removedId = prev[idx].tempId;
      return prev
        .filter((_, i) => i !== idx)
        .map((r) => (r.parentTempId === removedId ? { ...r, parentTempId: NONE } : r));
    });
  }

  async function saveTemplate(e: React.FormEvent) {
    e.preventDefault();
    const cleanedItems: TaskTemplateItem[] = tplItems
      .filter((r) => r.title.trim())
      .map((r) => ({
        tempId: r.tempId,
        parentTempId: r.parentTempId === NONE ? null : r.parentTempId,
        title: r.title.trim(),
        discipline: r.discipline === NONE ? null : r.discipline,
        startOffsetDays: r.startOffsetDays !== "" ? Number(r.startOffsetDays) : null,
        dueOffsetDays: r.dueOffsetDays !== "" ? Number(r.dueOffsetDays) : null,
        estimateHours: r.estimateHours !== "" ? Number(r.estimateHours) : null,
      }));
    if (!tplName.trim() || !cleanedItems.length || saving) return;

    const recurrence: TaskTemplateRecurrence | null = recEnabled
      ? {
          enabled: true,
          frequency: recFreq,
          interval: Math.max(1, Number(recInterval) || 1),
          nextRunDate: recNextRunDate || todayYmd(),
          projectId: isSuperAdmin && tplGlobal ? null : project.id,
          assigneeId: recAssigneeId,
        }
      : null;

    setSaving(true);
    try {
      await api("/task-templates", {
        method: "POST",
        body: {
          projectId: isSuperAdmin && tplGlobal ? null : project.id,
          name: tplName.trim(),
          description: tplDesc.trim() || null,
          discipline: tplDiscipline === NONE ? null : tplDiscipline,
          items: cleanedItems,
          recurrence,
        },
      });
      toast.success(t("created"));
      setCreateOpen(false);
      await reload();
    } catch (err) {
      apiError.show(err);
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api(`/task-templates/${deleteTarget.id}`, { method: "DELETE" });
      toast.success(t("deleted"));
      setDeleteTarget(null);
      await reload();
    } catch (err) {
      apiError.show(err);
    } finally {
      setDeleting(false);
    }
  }

  async function confirmApply(e: React.FormEvent) {
    e.preventDefault();
    if (!applyTarget || applying) return;
    setApplying(true);
    try {
      const res = await api<ApplyTemplateResult>(`/task-templates/${applyTarget.id}/apply`, {
        method: "POST",
        body: {
          projectId: project.id,
          baseDate: applyBaseDate || todayYmd(),
          assigneeId: applyAssigneeId,
        },
      });
      toast.success(t("applied", { count: res.createdCount }));
      setApplyTarget(null);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setApplying(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-medium">
            <Layers className="size-4 text-muted-foreground" />
            {t("title")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        {!archived && (
          <Button type="button" size="sm" variant="outline" onClick={openCreate}>
            <Plus className="size-3.5" />
            {t("new")}
          </Button>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {tc("loading")}
        </div>
      ) : templates.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {templates.map((tpl) => {
            const canDelete = !archived && (tpl.projectId !== null || isSuperAdmin);
            return (
              <li key={tpl.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{tpl.name}</span>
                    <span className="rounded border bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {tpl.projectId === null ? t("scopeOrg") : t("scopeProject")}
                    </span>
                    <DocDisciplineBadge discipline={tpl.discipline} />
                    <span className="text-xs text-muted-foreground tabular">
                      {t("itemCount", { count: tpl.items.length })}
                    </span>
                    {tpl.recurrence?.enabled && (
                      <span className="inline-flex items-center gap-1 rounded border border-primary/25 bg-primary/5 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                        <Repeat className="size-2.5" aria-hidden="true" />
                        {t(`frequencies.${tpl.recurrence.frequency}` as never)} · {tpl.recurrence.nextRunDate}
                      </span>
                    )}
                  </div>
                  {tpl.description && <p className="truncate text-xs text-muted-foreground">{tpl.description}</p>}
                </div>
                <div className="flex items-center gap-1.5">
                  {!archived && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => {
                        setApplyTarget(tpl);
                        setApplyBaseDate(todayYmd());
                        setApplyAssigneeId(tpl.recurrence?.assigneeId ?? null);
                      }}
                    >
                      <Play className="size-3" />
                      {t("apply")}
                    </Button>
                  )}
                  {canDelete && (
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setDeleteTarget(tpl)}
                      aria-label={tc("delete")}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={createOpen} onOpenChange={(o) => !saving && setCreateOpen(o)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("createTitle")}</DialogTitle>
            <DialogDescription>{t("createDescription")}</DialogDescription>
          </DialogHeader>
          <form id="task-template-form" onSubmit={saveTemplate} className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="tpl-name">{t("fields.name")}</Label>
                <Input id="tpl-name" value={tplName} maxLength={160} required onChange={(e) => setTplName(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label>{t("fields.discipline")}</Label>
                <Select value={tplDiscipline} onValueChange={setTplDiscipline}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={tc("none")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{tc("none")}</SelectItem>
                    {selectableDisciplines(meta.disciplines, tplDiscipline === NONE ? null : tplDiscipline).map((d) => (
                      <SelectItem key={d.code} value={d.code}>{formatDisciplineLabel(d, locale)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="tpl-desc">{t("fields.description")}</Label>
              <Textarea id="tpl-desc" rows={2} value={tplDesc} maxLength={5000} onChange={(e) => setTplDesc(e.target.value)} />
            </div>

            {isSuperAdmin && (
              <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/25 px-3 py-2">
                <div className="space-y-0.5">
                  <Label htmlFor="tpl-global" className="text-xs font-medium">{t("fields.isGlobal")}</Label>
                  <p className="text-[11px] text-muted-foreground">{t("fields.isGlobalHint")}</p>
                </div>
                <Switch id="tpl-global" checked={tplGlobal} onCheckedChange={setTplGlobal} />
              </div>
            )}

            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-medium">{t("fields.items")}</Label>
                <Button type="button" size="xs" variant="outline" onClick={addItemRow}>
                  <Plus className="size-3" />
                  {t("addItem")}
                </Button>
              </div>
              <div className="space-y-2">
                {tplItems.map((row, idx) => (
                  <div key={row.tempId} className="grid gap-2 rounded-md border bg-muted/20 p-2.5 sm:grid-cols-12">
                    <div className="grid gap-1 sm:col-span-5">
                      <Label className="text-[11px]">{t("fields.itemTitle")}</Label>
                      <Input
                        value={row.title}
                        placeholder={t("fields.itemTitlePlaceholder", { index: idx + 1 })}
                        required
                        onChange={(e) => updateItemRow(idx, { title: e.target.value })}
                      />
                    </div>
                    <div className="grid gap-1 sm:col-span-3">
                      <Label className="text-[11px]">{t("fields.parentItem")}</Label>
                      <Select value={row.parentTempId} onValueChange={(v) => updateItemRow(idx, { parentTempId: v })}>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>{tc("none")}</SelectItem>
                          {tplItems
                            .filter((cand) => cand.tempId !== row.tempId)
                            .map((cand, ci) => (
                              <SelectItem key={cand.tempId} value={cand.tempId}>
                                {cand.title.trim() || `#${ci + 1}`}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-1 sm:col-span-2">
                      <Label className="text-[11px]">{t("fields.startOffset")}</Label>
                      <Input
                        type="number"
                        value={row.startOffsetDays}
                        onChange={(e) => updateItemRow(idx, { startOffsetDays: e.target.value })}
                      />
                    </div>
                    <div className="grid gap-1 sm:col-span-2">
                      <div className="flex items-center justify-between">
                        <Label className="text-[11px]">{t("fields.dueOffset")}</Label>
                        {tplItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeItemRow(idx)}
                            className="text-xs text-destructive hover:underline"
                            aria-label={tc("delete")}
                          >
                            ×
                          </button>
                        )}
                      </div>
                      <Input
                        type="number"
                        value={row.dueOffsetDays}
                        onChange={(e) => updateItemRow(idx, { dueOffsetDays: e.target.value })}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <Label htmlFor="tpl-rec" className="text-xs font-medium">{t("fields.recurrence")}</Label>
                  <p className="text-[11px] text-muted-foreground">{t("fields.recurrenceHint")}</p>
                </div>
                <Switch id="tpl-rec" checked={recEnabled} onCheckedChange={setRecEnabled} />
              </div>
              {recEnabled && (
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="grid gap-1">
                    <Label className="text-xs">{t("fields.frequency")}</Label>
                    <Select value={recFreq} onValueChange={(v) => setRecFreq(v as "daily" | "weekly" | "monthly")}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="daily">{t("frequencies.daily")}</SelectItem>
                        <SelectItem value="weekly">{t("frequencies.weekly")}</SelectItem>
                        <SelectItem value="monthly">{t("frequencies.monthly")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="tpl-rec-int" className="text-xs">{t("fields.interval")}</Label>
                    <Input id="tpl-rec-int" type="number" min={1} max={365} value={recInterval} onChange={(e) => setRecInterval(e.target.value)} />
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="tpl-rec-date" className="text-xs">{t("fields.nextRunDate")}</Label>
                    <Input id="tpl-rec-date" type="date" value={recNextRunDate} onChange={(e) => setRecNextRunDate(e.target.value)} />
                  </div>
                  <div className="grid gap-1">
                    <Label className="text-xs">{t("fields.defaultAssignee")}</Label>
                    <UserPicker users={users} value={recAssigneeId} onChange={setRecAssigneeId} allowNone placeholder={tc("none")} />
                  </div>
                </div>
              )}
            </div>
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)} disabled={saving}>{tc("cancel")}</Button>
            <Button type="submit" form="task-template-form" disabled={saving || !tplName.trim() || !tplItems.some((i) => i.title.trim())}>
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              {tc("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={applyTarget !== null} onOpenChange={(o) => !o && !applying && setApplyTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("applyTitle", { name: applyTarget?.name ?? "" })}</DialogTitle>
            <DialogDescription>{t("applyDescription")}</DialogDescription>
          </DialogHeader>
          <form id="apply-template-form" onSubmit={confirmApply} className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="tpl-apply-date">{t("fields.baseDate")}</Label>
              <Input id="tpl-apply-date" type="date" value={applyBaseDate} required onChange={(e) => setApplyBaseDate(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>{t("fields.assignee")}</Label>
              <UserPicker users={users} value={applyAssigneeId} onChange={setApplyAssigneeId} allowNone placeholder={tc("none")} />
            </div>
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setApplyTarget(null)} disabled={applying}>{tc("cancel")}</Button>
            <Button type="submit" form="apply-template-form" disabled={applying}>
              {applying && <Loader2 className="size-3.5 animate-spin" />}
              {t("apply")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteTarget !== null} onOpenChange={(o) => !o && !deleting && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { name: deleteTarget?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleting} onClick={(e) => { e.preventDefault(); void confirmDelete(); }}>
              {deleting && <Loader2 className="size-3.5 animate-spin" />}
              {tc("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
