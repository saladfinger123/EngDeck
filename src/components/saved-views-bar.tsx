"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Bookmark, Check, Loader2, MoreHorizontal, Pencil, Plus, Share2, Trash2, Users, X } from "lucide-react";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAppData } from "@/components/app-data";
import type { SavedViewConfig } from "@/db/schema";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import type { SavedViewDTO, SavedViewType } from "@/server/services/saved-views";
import { useUrlState } from "@/app/(app)/tasks/use-url-state";

const SORT_URL_TO_CONFIG: Record<string, SavedViewConfig["sortBy"]> = {
  updated: "updated_at",
  created: "created_at",
  due: "due_date",
  priority: "priority",
  key: "number",
};

const CONFIG_TO_SORT_URL: Record<string, string> = {
  updated_at: "updated",
  created_at: "created",
  due_date: "due",
  priority: "priority",
  number: "key",
  waiting_since: "updated",
};

export function SavedViewsBar({
  lockedProject,
}: {
  lockedProject?: boolean;
}) {
  const t = useTranslations("tasks.savedViews");
  const tc = useTranslations("common");
  const routeParams = useParams<{ key?: string }>();
  const { me, projects } = useAppData();
  const { params, update } = useUrlState();
  const apiError = useApiError();

  const activeProjectKey = useMemo(() => {
    if (lockedProject && typeof routeParams?.key === "string") {
      return decodeURIComponent(routeParams.key).toUpperCase();
    }
    const p = params.get("project");
    return p ? p.toUpperCase() : null;
  }, [lockedProject, params, routeParams?.key]);

  const projectObj = useMemo(
    () => (activeProjectKey ? projects.find((p) => p.key.toUpperCase() === activeProjectKey) ?? null : null),
    [activeProjectKey, projects],
  );

  const canCreateShared = projectObj ? projectObj.canManage : me.role === "super_admin";
  const activeViewIdParam = params.get("sv");
  const activeViewId = activeViewIdParam && /^\d+$/.test(activeViewIdParam) ? Number(activeViewIdParam) : null;

  const [views, setViews] = useState<SavedViewDTO[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [saveOpen, setSaveOpen] = useState(false);
  const [editingView, setEditingView] = useState<SavedViewDTO | null>(null);
  const [name, setName] = useState("");
  const [isShared, setIsShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SavedViewDTO | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    const qs = projectObj ? `?project=${encodeURIComponent(projectObj.key)}` : "";
    api<SavedViewDTO[]>(`/saved-views${qs}`, { signal: ctrl.signal })
      .then((list) => {
        if (active) {
          setViews(list);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (active && !ctrl.signal.aborted) setLoaded(true);
      });
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [projectObj]);

  function currentConfigFromUrl(): { viewType: SavedViewType; config: SavedViewConfig } {
    const rawView = params.get("view");
    const viewType: SavedViewType =
      rawView === "board" || rawView === "timeline" || rawView === "calendar" ? rawView : "list";
    const config: SavedViewConfig = {};
    const q = params.get("q")?.trim();
    if (q) config.search = q;
    const status = params.get("status");
    const state = params.get("state");
    if (status) config.status = [status];
    else if (state && state !== "open") config.status = [`state:${state}`];
    const priority = params.get("priority");
    if (priority) config.priority = [priority];
    const type = params.get("type");
    if (type) config.type = [type];
    const discipline = params.get("discipline");
    if (discipline) config.discipline = [discipline];
    const assignee = params.get("assignee");
    if (assignee === "none") config.assignee = "unassigned";
    else if (assignee && /^\d+$/.test(assignee)) config.assignee = Number(assignee);
    const due = params.get("due");
    if (due === "overdue") config.overdueOnly = true;
    else if (due === "week") config.dueThisWeek = true;
    if (params.get("waiting") === "true") config.waitingOnly = true;
    const ep = params.get("externalPartyId");
    if (ep && /^\d+$/.test(ep)) config.externalPartyId = Number(ep);
    const sort = params.get("sort");
    if (sort && SORT_URL_TO_CONFIG[sort]) config.sortBy = SORT_URL_TO_CONFIG[sort];

    if (projectObj) {
      try {
        const rawCols = window.localStorage.getItem(`engdeck:project-columns:${me.id}:${projectObj.key}`);
        if (rawCols) {
          const parsed = JSON.parse(rawCols);
          if (Array.isArray(parsed)) {
            const cols = parsed.filter((c): c is string => typeof c === "string" && c.length > 0).slice(0, 40);
            if (cols.length) config.columns = cols;
          }
        }
      } catch {
        // Ignore storage read error
      }
    }
    return { viewType, config };
  }

  function applySavedView(view: SavedViewDTO) {
    const cfg = view.config ?? {};
    const patch: Record<string, string | null> = {
      q: cfg.search || null,
      status: null,
      state: null,
      priority: cfg.priority?.[0] ?? null,
      type: cfg.type?.[0] ?? null,
      discipline: cfg.discipline?.[0] ?? null,
      assignee:
        cfg.assignee === "unassigned"
          ? "none"
          : cfg.assignee === "me"
            ? String(me.id)
            : typeof cfg.assignee === "number"
              ? String(cfg.assignee)
              : null,
      due: cfg.overdueOnly ? "overdue" : cfg.dueThisWeek ? "week" : null,
      waiting: cfg.waitingOnly ? "true" : null,
      externalPartyId: cfg.externalPartyId != null ? String(cfg.externalPartyId) : null,
      sort: cfg.sortBy && CONFIG_TO_SORT_URL[cfg.sortBy] && CONFIG_TO_SORT_URL[cfg.sortBy] !== "updated"
        ? CONFIG_TO_SORT_URL[cfg.sortBy]
        : null,
      followUp: null,
      level: null,
      parent: null,
      sv: String(view.id),
    };
    const firstStatus = cfg.status?.[0];
    if (firstStatus) {
      if (firstStatus.startsWith("state:")) patch.state = firstStatus.slice(6);
      else patch.status = firstStatus;
    }
    if (lockedProject) {
      patch.view = view.viewType === "list" ? null : view.viewType;
    }
    if (projectObj && Array.isArray(cfg.columns) && cfg.columns.length > 0) {
      try {
        window.localStorage.setItem(
          `engdeck:project-columns:${me.id}:${projectObj.key}`,
          JSON.stringify(cfg.columns),
        );
      } catch {
        // Ignore storage write error
      }
      window.dispatchEvent(
        new CustomEvent("engdeck:apply-saved-view-columns", {
          detail: { projectKey: projectObj.key, columns: cfg.columns },
        }),
      );
    }
    update(patch);
  }

  function openCreateDialog() {
    setEditingView(null);
    setName("");
    setIsShared(false);
    setSaveOpen(true);
  }

  function openEditDialog(view: SavedViewDTO) {
    setEditingView(view);
    setName(view.name);
    setIsShared(view.isShared);
    setSaveOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      const { viewType, config } = currentConfigFromUrl();
      if (editingView) {
        const updated = await api<SavedViewDTO>(`/saved-views/${editingView.id}`, {
          method: "PATCH",
          body: {
            name: trimmed,
            ...(canCreateShared ? { isShared } : {}),
          },
        });
        setViews((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
        toast.success(t("updated"));
      } else {
        const created = await api<SavedViewDTO>("/saved-views", {
          method: "POST",
          body: {
            projectId: projectObj?.id ?? null,
            name: trimmed,
            isShared: canCreateShared ? isShared : false,
            viewType,
            config,
          },
        });
        setViews((prev) => [...prev, created]);
        update({ sv: String(created.id) }, { resetPage: false });
        toast.success(t("created"));
      }
      setSaveOpen(false);
    } catch (err) {
      apiError.show(err);
    } finally {
      setSaving(false);
    }
  }

  async function handleOverwriteConfig(view: SavedViewDTO) {
    try {
      const { viewType, config } = currentConfigFromUrl();
      const updated = await api<SavedViewDTO>(`/saved-views/${view.id}`, {
        method: "PATCH",
        body: { viewType, config },
      });
      setViews((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
      toast.success(t("filtersUpdated"));
    } catch (err) {
      apiError.show(err);
    }
  }

  async function handleToggleShare(view: SavedViewDTO) {
    try {
      const updated = await api<SavedViewDTO>(`/saved-views/${view.id}`, {
        method: "PATCH",
        body: { isShared: !view.isShared },
      });
      setViews((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
      toast.success(updated.isShared ? t("sharedToast") : t("unsharedToast"));
    } catch (err) {
      apiError.show(err);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api(`/saved-views/${deleteTarget.id}`, { method: "DELETE" });
      setViews((prev) => prev.filter((v) => v.id !== deleteTarget.id));
      if (activeViewId === deleteTarget.id) {
        update({ sv: null }, { resetPage: false });
      }
      toast.success(t("deleted"));
      setDeleteTarget(null);
    } catch (err) {
      apiError.show(err);
    } finally {
      setDeleting(false);
    }
  }

  if (!loaded && views.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label={t("label")}>
      <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
        <Bookmark className="size-3.5" />
        {t("label")}:
      </span>

      {views.map((v) => {
        const active = activeViewId === v.id;
        return (
          <div
            key={v.id}
            className={cn(
              "inline-flex items-center rounded-md border text-xs transition-colors",
              active
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-card text-foreground/85 hover:bg-muted/60",
            )}
          >
            <button
              type="button"
              onClick={() => applySavedView(v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 font-medium"
              title={v.isShared ? t("sharedHint") : t("personalHint")}
            >
              {v.isShared && <Users className="size-3 shrink-0 opacity-75" />}
              <span className="max-w-36 truncate">{v.name}</span>
              {active && <Check className="size-3 shrink-0" />}
            </button>
            {v.canEdit && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={t("actionsFor", { name: v.name })}
                    className="flex items-center justify-center rounded-e-md px-1 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <MoreHorizontal className="size-3" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onSelect={() => openEditDialog(v)}>
                    <Pencil />
                    {t("rename")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void handleOverwriteConfig(v)}>
                    <Bookmark />
                    {t("updateFilters")}
                  </DropdownMenuItem>
                  {canCreateShared && (
                    <DropdownMenuItem onSelect={() => void handleToggleShare(v)}>
                      <Share2 />
                      {v.isShared ? t("makePersonal") : t("shareWithTeam")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => setDeleteTarget(v)}>
                    <Trash2 />
                    {tc("delete")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        );
      })}

      {activeViewId !== null && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="h-7 gap-1 px-2 text-xs text-muted-foreground"
          onClick={() => update({ sv: null }, { resetPage: false })}
        >
          <X className="size-3" />
          {t("clearActive")}
        </Button>
      )}

      <Button
        type="button"
        variant="outline"
        size="xs"
        className="h-7 gap-1 px-2.5 text-xs"
        onClick={openCreateDialog}
      >
        <Plus className="size-3.5" />
        {t("saveCurrent")}
      </Button>

      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingView ? t("editTitle") : t("saveTitle")}</DialogTitle>
            <DialogDescription>
              {projectObj
                ? t("saveDescriptionProject", { project: projectObj.key })
                : t("saveDescriptionGlobal")}
            </DialogDescription>
          </DialogHeader>
          <form id="saved-view-form" onSubmit={handleSave} className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="sv-name">{t("nameLabel")}</Label>
              <Input
                id="sv-name"
                autoFocus
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("namePlaceholder")}
                required
              />
            </div>
            {canCreateShared && (
              <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2.5">
                <div className="space-y-0.5">
                  <Label htmlFor="sv-shared" className="text-sm font-medium">
                    {t("shareToggle")}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {projectObj ? t("shareHintProject") : t("shareHintGlobal")}
                  </p>
                </div>
                <Switch id="sv-shared" checked={isShared} onCheckedChange={setIsShared} />
              </div>
            )}
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSaveOpen(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" form="saved-view-form" disabled={saving || !name.trim()}>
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
    </div>
  );
}
