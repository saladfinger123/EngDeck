"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { CalendarRange, CheckCircle2, Diamond, Loader2, MoreHorizontal, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/empty-state";
import type { MilestoneDTO } from "@/server/services/milestones";
import { api } from "@/lib/api-client";
import { daysFromToday } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

export function MilestonesPanel({ projectKey, milestones, canEdit }: { projectKey: string; milestones: MilestoneDTO[]; canEdit: boolean }) {
  const t = useTranslations("milestones");
  const [dialog, setDialog] = useState<{ milestone: MilestoneDTO | null } | null>(null);
  const open = milestones.filter((m) => m.status === "open");
  const closed = milestones.filter((m) => m.status === "closed");

  return (
    <div className="max-w-4xl space-y-4">
      {canEdit && milestones.length > 0 && (
        <div className="flex justify-end">
          <Button onClick={() => setDialog({ milestone: null })}>
            <Plus />
            {t("new")}
          </Button>
        </div>
      )}
      {milestones.length === 0 ? (
        <EmptyState
          icon={Diamond}
          title={t("empty")}
          description={t("emptyBody")}
          action={
            canEdit && (
              <Button onClick={() => setDialog({ milestone: null })}>
                <Plus />
                {t("new")}
              </Button>
            )
          }
        />
      ) : (
        <>
          <ul className="space-y-3">
            {open.map((m) => (
              <MilestoneCard key={m.id} m={m} projectKey={projectKey} canEdit={canEdit} onEdit={() => setDialog({ milestone: m })} />
            ))}
          </ul>
          {closed.length > 0 && (
            <div className="space-y-3">
              <h3 className="pt-2 text-sm font-medium text-muted-foreground">
                {t("closed")} · {closed.length}
              </h3>
              <ul className="space-y-3">
                {closed.map((m) => (
                  <MilestoneCard key={m.id} m={m} projectKey={projectKey} canEdit={canEdit} onEdit={() => setDialog({ milestone: m })} />
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {dialog && <MilestoneDialog projectKey={projectKey} milestone={dialog.milestone} onClose={() => setDialog(null)} />}
    </div>
  );
}

function MilestoneCard({ m, projectKey, canEdit, onEdit }: { m: MilestoneDTO; projectKey: string; canEdit: boolean; onEdit: () => void }) {
  const t = useTranslations("milestones");
  const tc = useTranslations("common");
  const format = useFormatter();
  const router = useRouter();
  const apiError = useApiError();
  const pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
  const closed = m.status === "closed";
  const fmt = (d: string) => {
    const [y, mo, day] = d.split("-").map(Number);
    return format.dateTime(new Date(y, mo - 1, day), { dateStyle: "medium" });
  };

  async function run(fn: () => Promise<unknown>, message: string) {
    try {
      await fn();
      toast.success(message);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    }
  }

  return (
    <li className={cn("rounded-xl border bg-card p-4", closed && "bg-muted/30")}>
      <div className="flex items-start gap-3">
        <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg", closed ? "bg-success/15 text-success" : "bg-primary/10 text-primary")}>
          {closed ? <CheckCircle2 className="size-4" /> : <Diamond className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={cn("truncate font-medium", closed && "text-muted-foreground")}>{m.name}</h3>
            {m.isOverdue && <span className="rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">{t("overdue")}</span>}
            {!closed && !m.isOverdue && m.dueDate && daysFromToday(m.dueDate) <= 14 && (
              <span className="rounded-md bg-warning/15 px-1.5 py-0.5 text-xs font-medium text-warning">{t("daysLeft", { days: daysFromToday(m.dueDate) })}</span>
            )}
          </div>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground tabular">
            <CalendarRange className="size-3.5" />
            {m.startDate || m.dueDate ? `${m.startDate ? fmt(m.startDate) : "…"} – ${m.dueDate ? fmt(m.dueDate) : "…"}` : t("noDates")}
          </p>
          {m.description && <p className="mt-2 text-sm whitespace-pre-wrap text-muted-foreground">{m.description}</p>}
          <div className="mt-3 flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
              <div className={cn("h-full rounded-full transition-all", closed ? "bg-success" : "bg-primary")} style={{ width: `${pct}%` }} />
            </div>
            <span className="w-10 text-right text-sm font-medium tabular">{pct}%</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
            <span className="tabular">{t("progress", { done: m.done, total: m.total })}</span>
            <Link href={`/projects/${projectKey}?tab=tasks&view=board&milestone=${m.id}`} className="text-primary hover:underline">
              {t("viewTasks")}
            </Link>
          </div>
        </div>
        {canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={tc("actions")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil />
                {tc("edit")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => run(() => api(`/milestones/${m.id}`, { method: "PATCH", body: { status: closed ? "open" : "closed" } }), t("updated"))}
              >
                {closed ? <RotateCcw /> : <CheckCircle2 />}
                {closed ? t("reopen") : t("close")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => {
                  if (window.confirm(t("deleteConfirm", { name: m.name }))) void run(() => api(`/milestones/${m.id}`, { method: "DELETE" }), t("deleted"));
                }}
              >
                <Trash2 />
                {tc("delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </li>
  );
}

function MilestoneDialog({ projectKey, milestone, onClose }: { projectKey: string; milestone: MilestoneDTO | null; onClose: () => void }) {
  const t = useTranslations("milestones");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({
    name: milestone?.name ?? "",
    description: milestone?.description ?? "",
    startDate: milestone?.startDate ?? "",
    dueDate: milestone?.dueDate ?? "",
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const dateError = !!form.startDate && !!form.dueDate && form.startDate > form.dueDate;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || dateError) return;
    setPending(true);
    const body = { name: form.name.trim(), description: form.description.trim() || null, startDate: form.startDate || null, dueDate: form.dueDate || null };
    try {
      if (milestone) await api(`/milestones/${milestone.id}`, { method: "PATCH", body });
      else await api(`/projects/${projectKey}/milestones`, { body });
      toast.success(milestone ? t("updated") : t("created"));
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
          <DialogTitle>{milestone ? t("form.editTitle") : t("form.createTitle")}</DialogTitle>
        </DialogHeader>
        <form id="milestone-form" onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="ms-name">{t("form.name")}</Label>
            <Input id="ms-name" autoFocus value={form.name} placeholder={t("form.namePlaceholder")} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="ms-start">{t("form.startDate")}</Label>
              <Input id="ms-start" type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="ms-due">{t("form.dueDate")}</Label>
              <Input id="ms-due" type="date" value={form.dueDate} aria-invalid={dateError} onChange={(e) => set("dueDate", e.target.value)} />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ms-desc">{t("form.description")}</Label>
            <Textarea id="ms-desc" rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="milestone-form" disabled={pending || !form.name.trim() || dateError}>
            {pending && <Loader2 className="animate-spin" />}
            {milestone ? tc("save") : tc("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
