"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Archive, ArchiveRestore, Loader2, Trash2 } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAppData } from "@/components/app-data";
import { ProjectAppearancePicker } from "@/components/project-badge";
import { normalizeProjectIcon, type ProjectIconKey } from "@/lib/project-appearance";
import { UserPicker } from "@/components/user-picker";
import type { ProjectDTO } from "@/server/services/projects";
import { api } from "@/lib/api-client";
import { PROJECT_COLORS } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";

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
  });
  const [pending, setPending] = useState<string | null>(null);
  const [confirmKey, setConfirmKey] = useState("");
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const dateError = !!form.startDate && !!form.endDate && form.startDate > form.endDate;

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
          if (!form.name.trim() || dateError) return;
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
          <div className="flex justify-end">
            <Button type="submit" disabled={pending === "save"}>
              {pending === "save" && <Loader2 className="animate-spin" />}
              {tc("save")}
            </Button>
          </div>
        </fieldset>
      </form>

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
