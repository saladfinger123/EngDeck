"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAppData, type PickerUser } from "@/components/app-data";
import { ExternalPartyPicker } from "@/components/external-party-picker";
import { LabelChip, type LabelLike } from "@/components/label-chip";
import { ProjectBadge } from "@/components/project-badge";
import { ParentTaskPicker, type ParentTaskRef } from "@/components/tasks/parent-task-picker";
import { MetaSelect } from "@/components/meta-select";
import { UserPicker } from "@/components/user-picker";
import type { CustomFieldDef } from "@/server/services/custom-fields";
import { formatDisciplineLabel, selectableDisciplines } from "@/lib/doc-engineering";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

export type NewTaskDefaults = { projectId?: number; statusId?: number };
type LabelOpt = LabelLike & { projectId: number | null };

export function NewTaskDialog({ open, defaults, onOpenChange }: { open: boolean; defaults: NewTaskDefaults; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations("tasks");
  const locale = useLocale();
  const tc = useTranslations("common");
  const tcf = useTranslations("customFields");
  const te = useTranslations("errors");
  const { projects, meta, me } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const titleRef = useRef<HTMLInputElement>(null);
  const dueRef = useRef<HTMLInputElement>(null);
  const closureResultRef = useRef<HTMLTextAreaElement>(null);
  const defaultPriority = meta.priorities.find((p) => p.key === "medium")?.id ?? null;
  const defaultType = meta.types.find((type) => type.key === "coordination")?.id ?? meta.types[0]?.id ?? null;
  const [form, setForm] = useState({
    projectId: defaults.projectId ?? projects[0]?.id ?? null,
    statusId: defaults.statusId ?? null,
    title: "",
    description: "",
    typeId: defaultType as number | null,
    discipline: null as string | null,
    priorityId: defaultPriority as number | null,
    assigneeId: me.id as number | null,
    reviewerId: null as number | null,
    startDate: "",
    dueDate: "",
    waitingSince: "",
    nextFollowUpDate: "",
    nextAction: "",
    externalPartyId: null as number | null,
    waitingOn: "",
    completionCriteria: "",
  });
  const [parentTask, setParentTask] = useState<ParentTaskRef | null>(null);
  const [closureOpen, setClosureOpen] = useState(false);
  const [closureResult, setClosureResult] = useState("");
  const [closureUrl, setClosureUrl] = useState("");
  const [members, setMembers] = useState<PickerUser[]>([]);
  const [labels, setLabels] = useState<LabelOpt[]>([]);
  const [selectedLabels, setSelectedLabels] = useState<number[]>([]);
  const [fieldDefs, setFieldDefs] = useState<CustomFieldDef[]>([]);
  const [customValues, setCustomValues] = useState<Record<string, unknown>>({});
  const [pending, setPending] = useState(false);
  const [titleError, setTitleError] = useState(false);
  const [titleTouched, setTitleTouched] = useState(false);
  const [dueTouched, setDueTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const [closureError, setClosureError] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const cancelClosure = () => {
    setClosureOpen(false);
    setClosureError(false);
    set("statusId", meta.statuses.find((status) => status.category === "todo")?.id ?? null);
    setClosureResult("");
    setClosureUrl("");
  };
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setTitleError(false);
      setTitleTouched(false);
      setDueTouched(false);
      setSubmitted(false);
      setTouchedFields({});
      setClosureError(false);
    }
    onOpenChange(nextOpen);
  };

  useEffect(() => {
    if (!open || !form.projectId) return;
    const ctrl = new AbortController();
    const pid = form.projectId;
    Promise.all([
      api<PickerUser[]>(`/projects/${pid}/members`, { signal: ctrl.signal }),
      api<LabelOpt[]>(`/projects/${pid}/labels`, { signal: ctrl.signal }),
      api<CustomFieldDef[]>(`/projects/${pid}/custom-fields`, { signal: ctrl.signal }),
    ])
      .then(([list, labelList, defs]) => {
        setMembers(list);
        setLabels(labelList);
        setFieldDefs(defs);
        setSelectedLabels([]);
        setCustomValues({});
        setParentTask(null);
        setForm((f) => ({
          ...f,
          externalPartyId: null,
          assigneeId: list.some((m) => m.id === f.assigneeId) ? f.assigneeId : null,
          reviewerId: list.some((m) => m.id === f.reviewerId) ? f.reviewerId : null,
        }));
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [open, form.projectId]);

  const dateError = useMemo(
    () => !!form.startDate && !!form.dueDate && form.startDate > form.dueDate,
    [form.startDate, form.dueDate],
  );

  const isCustomFieldMissing = (d: CustomFieldDef) => {
    if (!d.required) return false;
    const v = customValues[d.key];
    return v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
  };
  const missingRequired = fieldDefs.filter(isCustomFieldMissing);
  const showTitleError = titleError || ((titleTouched || submitted) && !form.title.trim());
  const showDateError = (dueTouched || submitted) && dateError;
  const showCustomFieldError = (d: CustomFieldDef) => Boolean((submitted || touchedFields[d.key]) && isCustomFieldMissing(d));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (!form.title.trim()) {
      setTitleError(true);
      titleRef.current?.focus();
      return;
    }
    if (!form.projectId) {
      document.getElementById("nt-project")?.focus();
      return;
    }
    if (dateError) {
      dueRef.current?.focus();
      return;
    }
    if (missingRequired.length) {
      toast.error(tcf("requiredMissing", { name: missingRequired[0].name }));
      document.getElementById(`nt-cf-${missingRequired[0].key}`)?.focus();
      return;
    }
    setPending(true);
    try {
      const selectedStatus = meta.statuses.find((status) => status.id === form.statusId);
      const isClosed = selectedStatus?.category === "done" || selectedStatus?.category === "cancelled";
      if (isClosed && !closureResult.trim()) {
        setClosureOpen(true);
        setPending(false);
        return;
      }
      const task = await api<{ key: string }>("/tasks", {
        body: {
          ...form,
          title: form.title.trim(),
          description: form.description.trim() || null,
          startDate: form.startDate || null,
          dueDate: form.dueDate || null,
          waitingSince: form.waitingSince || null,
          nextFollowUpDate: form.nextFollowUpDate || null,
          nextAction: form.nextAction.trim() || null,
          externalPartyId: form.externalPartyId,
          waitingOn: form.waitingOn.trim() || null,
          completionCriteria: form.completionCriteria.trim() || null,
          ...(isClosed ? { closure: { result: closureResult.trim(), evidence: closureUrl.trim() ? [{ kind: "url", url: closureUrl.trim(), label: closureUrl.trim() }] : [] } } : {}),
          parentId: parentTask?.id ?? undefined,
          discipline: form.discipline || undefined,
          statusId: form.statusId || undefined,
        },
      });
      if (selectedLabels.length) {
        await api(`/tasks/${task.key}/labels`, { method: "PUT", body: { labelIds: selectedLabels } });
      }
      const values = Object.fromEntries(Object.entries(customValues).filter(([, v]) => v !== null && v !== undefined && v !== ""));
      if (Object.keys(values).length) {
        await api(`/tasks/${task.key}/custom-fields`, { method: "PATCH", body: { values } });
      }
      toast.success(t("new.created", { key: task.key }), {
        action: { label: tc("viewAll"), onClick: () => router.push(`/tasks/${task.key}`) },
      });
      handleOpenChange(false);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  const stageDef = fieldDefs.find((def) => def.key === "occurrence_stage");
  const primaryDefs = fieldDefs.filter((def) => def.key !== "occurrence_stage" && (def.key !== "story_points" || def.required));
  const advancedDefs = fieldDefs.filter((def) => def.key === "story_points" && !def.required);
  const showExtras = labels.length > 0 || primaryDefs.length > 0 || advancedDefs.length > 0;
  const selectedProject = projects.find((p) => p.id === form.projectId);
  const selectedStatus = meta.statuses.find((status) => status.id === form.statusId);
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 border-b px-5 py-4 pr-10">
          <DialogTitle>{t("new.title")}</DialogTitle>
          <DialogDescription>{t("new.description")}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-5 py-4">
        {projects.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{t("new.noProjects")}</p>
        ) : (
          <form id="new-task" onSubmit={submit} noValidate className="grid min-w-0 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="nt-title">{t("fields.title")}</Label>
              <Input
                ref={titleRef}
                id="nt-title"
                autoFocus
                value={form.title}
                aria-invalid={showTitleError ? true : false}
                aria-describedby={showTitleError ? "nt-title-error" : undefined}
                onBlur={() => setTitleTouched(true)}
                onChange={(e) => {
                  set("title", e.target.value);
                  setTitleError(false);
                }}
                placeholder={t("fields.titlePlaceholder")}
              />
              {showTitleError && (
                <p id="nt-title-error" className="text-xs text-destructive">
                  {tcf("requiredMissing", { name: t("fields.title") })}
                </p>
              )}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="nt-desc">{t("fields.description")}</Label>
              <Textarea
                id="nt-desc"
                rows={3}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder={t("fields.descriptionPlaceholder")}
              />
            </div>
            <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="nt-project">{t("fields.project")}</Label>
                <Select value={form.projectId ? String(form.projectId) : undefined} onValueChange={(v) => set("projectId", Number(v))}>
                  <SelectTrigger
                    id="nt-project"
                    className="w-full"
                    title={selectedProject ? `${selectedProject.key} ${selectedProject.name}` : undefined}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        <ProjectBadge project={p} size="xs" className="shrink-0" />
                        <span className="shrink-0 font-mono text-xs text-muted-foreground">{p.key}</span>
                        <span className="min-w-0 truncate">{p.name}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="nt-status">{t("fields.status")}</Label>
                <MetaSelect id="nt-status" kind="status" value={form.statusId} onChange={(v) => {
                  set("statusId", v);
                  const category = meta.statuses.find((status) => status.id === v)?.category;
                  if (category === "done" || category === "cancelled") setClosureOpen(true);
                  else { setClosureResult(""); setClosureUrl(""); setClosureError(false); }
                }} />
              </div>
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="nt-type">{t("fields.type")}</Label>
                <MetaSelect id="nt-type" kind="type" value={form.typeId} onChange={(v) => set("typeId", v)} />
              </div>
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="nt-assignee">{t("fields.assignee")}</Label>
                <UserPicker id="nt-assignee" users={members} value={form.assigneeId} onChange={(v) => set("assigneeId", v)} />
              </div>
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="nt-reviewer">{t("fields.reviewer")}</Label>
                <UserPicker id="nt-reviewer" users={members} value={form.reviewerId} onChange={(v) => set("reviewerId", v)} placeholder={tc("none")} />
              </div>
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="nt-priority">{t("fields.priority")}</Label>
                <MetaSelect id="nt-priority" kind="priority" value={form.priorityId} onChange={(v) => set("priorityId", v)} allowNone />
              </div>
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="nt-discipline">{t("fields.discipline")}</Label>
                <Select value={form.discipline ?? "__none__"} onValueChange={(v) => set("discipline", v === "__none__" ? null : v)}>
                  <SelectTrigger id="nt-discipline" className="w-full">
                    <SelectValue placeholder={tc("none")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{tc("none")}</SelectItem>
                    {selectableDisciplines(meta.disciplines, form.discipline).map((d) => (
                      <SelectItem key={d.code} value={d.code}>
                        <span className="min-w-0 truncate">{formatDisciplineLabel(d, locale)}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="nt-parent">{t("fields.parent")}</Label>
                <ParentTaskPicker id="nt-parent" projectKeyOrId={form.projectId} value={parentTask} onChange={setParentTask} />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:col-span-2">
                <div className="grid gap-2">
                  <Label htmlFor="nt-start">{t("fields.startDate")}</Label>
                  <Input
                    id="nt-start"
                    type="date"
                    value={form.startDate}
                    onBlur={() => setDueTouched(true)}
                    onChange={(e) => set("startDate", e.target.value)}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="nt-due">{t("fields.dueDate")}</Label>
                  <Input
                    ref={dueRef}
                    id="nt-due"
                    type="date"
                    value={form.dueDate}
                    aria-invalid={showDateError ? true : false}
                    aria-describedby={showDateError ? "nt-due-error" : undefined}
                    onBlur={() => setDueTouched(true)}
                    onChange={(e) => set("dueDate", e.target.value)}
                  />
                  {showDateError && (
                    <p id="nt-due-error" className="text-xs text-destructive">
                      {te("validation")}
                    </p>
                  )}
                </div>
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="nt-next-action">{t("fields.nextAction")}</Label>
                <Input id="nt-next-action" value={form.nextAction} maxLength={500} onChange={(e) => set("nextAction", e.target.value)} />
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="nt-external-party">{t("fields.waitingOn")}</Label>
                <ExternalPartyPicker
                  id="nt-external-party"
                  projectId={form.projectId}
                  value={form.externalPartyId}
                  waitingOn={form.waitingOn}
                  onChange={({ externalPartyId, waitingOn }) => {
                    setForm((f) => ({
                      ...f,
                      externalPartyId,
                      waitingOn: waitingOn ?? "",
                    }));
                  }}
                />
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="nt-completion-criteria">{t("fields.completionCriteria")}</Label>
                <Textarea id="nt-completion-criteria" rows={2} value={form.completionCriteria} maxLength={20_000} onChange={(e) => set("completionCriteria", e.target.value)} />
                <p className="text-xs text-muted-foreground">{t("plan.criteriaHint")}</p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:col-span-2">
                <div className="grid gap-2">
                  <Label htmlFor="nt-waiting">{t("fields.waitingSince")}</Label>
                  <Input id="nt-waiting" type="date" value={form.waitingSince} onChange={(e) => set("waitingSince", e.target.value)} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="nt-follow-up">{t("fields.nextFollowUpDate")}</Label>
                  <Input id="nt-follow-up" type="date" value={form.nextFollowUpDate} onChange={(e) => set("nextFollowUpDate", e.target.value)} />
                </div>
              </div>
              {stageDef && (() => {
                const err = showCustomFieldError(stageDef);
                const cfId = `nt-cf-${stageDef.key}`;
                const errId = `${cfId}-error`;
                return (
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor={cfId}>
                      {stageDef.name}
                      {stageDef.required && <span className="text-destructive">*</span>}
                    </Label>
                    <NewCustomFieldInput
                      id={cfId}
                      def={stageDef}
                      value={customValues[stageDef.key] ?? null}
                      members={members}
                      invalid={err}
                      errorId={err ? errId : undefined}
                      onBlur={() => setTouchedFields((tFields) => ({ ...tFields, [stageDef.key]: true }))}
                      onChange={(v) => setCustomValues((c) => ({ ...c, [stageDef.key]: v }))}
                    />
                    {err && (
                      <p id={errId} className="text-xs text-destructive">
                        {tcf("requiredMissing", { name: stageDef.name })}
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>

            {showExtras && (
              <div className="grid gap-3 rounded-lg border p-3">
                <p className="text-xs font-medium text-muted-foreground">{t("new.more")}</p>
                {labels.length > 0 && (
                  <div className="grid gap-2">
                    <Label htmlFor="nt-labels">{t("new.labels")}</Label>
                    <LabelMultiSelect
                      id="nt-labels"
                      options={labels}
                      value={selectedLabels}
                      onChange={setSelectedLabels}
                      placeholder={t("new.labelsPlaceholder")}
                    />
                  </div>
                )}
                {primaryDefs.length > 0 && (
                  <div className="grid gap-3">
                    <p className="text-sm leading-none font-medium">{t("new.customFields")}</p>
                    {primaryDefs.map((def) => {
                      const err = showCustomFieldError(def);
                      const cfId = `nt-cf-${def.key}`;
                      const errId = `${cfId}-error`;
                      return (
                        <div key={def.id} className="grid gap-1.5 sm:grid-cols-[7rem_minmax(0,1fr)] sm:items-center">
                          <Label htmlFor={cfId} className="truncate text-sm font-normal text-muted-foreground" title={def.name}>
                            {def.name}
                            {def.required && <span className="ml-0.5 text-destructive">*</span>}
                          </Label>
                          <NewCustomFieldInput
                            id={cfId}
                            def={def}
                            value={customValues[def.key] ?? null}
                            members={members}
                            invalid={err}
                            errorId={err ? errId : undefined}
                            onBlur={() => setTouchedFields((tFields) => ({ ...tFields, [def.key]: true }))}
                            onChange={(v) => setCustomValues((c) => ({ ...c, [def.key]: v }))}
                          />
                          {err && (
                            <p id={errId} className="text-xs text-destructive sm:col-start-2">
                              {tcf("requiredMissing", { name: def.name })}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {advancedDefs.length > 0 && (
                  <details className="rounded-md border px-3 py-2">
                    <summary className="cursor-pointer text-sm font-medium">{t("moreFields")}</summary>
                    <div className="mt-3 grid gap-3">
                      {advancedDefs.map((def) => {
                        const cfId = `nt-cf-${def.key}`;
                        return (
                          <div key={def.id} className="grid gap-1.5 sm:grid-cols-[7rem_minmax(0,1fr)] sm:items-center">
                            <Label htmlFor={cfId} className="truncate text-sm font-normal text-muted-foreground" title={def.name}>{def.name}</Label>
                            <NewCustomFieldInput
                              id={cfId}
                              def={def}
                              value={customValues[def.key] ?? null}
                              members={members}
                              onChange={(v) => setCustomValues((c) => ({ ...c, [def.key]: v }))}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </details>
                )}
              </div>
            )}
          </form>
        )}
        </div>
        <DialogFooter className="m-0 shrink-0 rounded-b-xl border-t bg-muted/50 px-5 py-3">
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="new-task" disabled={pending || projects.length === 0}>
            {pending && <Loader2 className="animate-spin" />}
            {pending ? tc("creating") : t("new.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
      <Dialog open={closureOpen} onOpenChange={(nextOpen) => nextOpen ? setClosureOpen(true) : cancelClosure()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(`closures.${selectedStatus?.category === "cancelled" ? "cancelTitle" : "doneTitle"}`)}</DialogTitle>
            <DialogDescription>{t("closures.description")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="nt-closure-result">{t("closures.result")}</Label>
              <Textarea
                ref={closureResultRef}
                id="nt-closure-result"
                value={closureResult}
                aria-invalid={closureError ? true : false}
                aria-describedby={closureError ? "nt-closure-result-error" : undefined}
                onChange={(e) => {
                  setClosureResult(e.target.value);
                  if (e.target.value.trim()) setClosureError(false);
                }}
                rows={4}
              />
              {closureError && (
                <p id="nt-closure-result-error" className="text-xs text-destructive">
                  {tcf("requiredMissing", { name: t("closures.result") })}
                </p>
              )}
            </div>
            <div className="grid gap-1.5"><Label htmlFor="nt-closure-url">{t("closures.urlEvidence")}</Label><Input id="nt-closure-url" type="url" value={closureUrl} onChange={(e) => setClosureUrl(e.target.value)} placeholder="https://" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={cancelClosure}>{tc("cancel")}</Button>
            <Button
              onClick={() => {
                if (!closureResult.trim()) {
                  setClosureError(true);
                  closureResultRef.current?.focus();
                  return;
                }
                setClosureError(false);
                setClosureOpen(false);
              }}
            >
              {t("closures.submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

function LabelMultiSelect({
  id,
  options,
  value,
  onChange,
  placeholder,
}: {
  id?: string;
  options: LabelOpt[];
  value: number[];
  onChange: (ids: number[]) => void;
  placeholder: string;
}) {
  const selected = options.filter((o) => value.includes(o.id));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button id={id} type="button" className="flex min-h-9 w-full flex-wrap items-center gap-1 rounded-md border bg-transparent px-2.5 py-1.5 text-left text-sm hover:bg-muted/40">
          {selected.length ? selected.map((l) => <LabelChip key={l.id} label={l} />) : <span className="text-muted-foreground">{placeholder}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandList>
            <CommandEmpty>—</CommandEmpty>
            <CommandGroup>
              {options.map((l) => {
                const on = value.includes(l.id);
                return (
                  <CommandItem
                    key={l.id}
                    value={l.name}
                    onSelect={() => onChange(on ? value.filter((id) => id !== l.id) : [...value, l.id])}
                  >
                    <LabelChip label={l} />
                    <span className="flex-1" />
                    {on && <Check className="size-4" />}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

const NONE = "__none__";

function NewCustomFieldInput({
  id,
  def,
  value,
  members,
  invalid,
  errorId,
  onBlur,
  onChange,
}: {
  id?: string;
  def: CustomFieldDef;
  value: unknown;
  members: PickerUser[];
  invalid?: boolean;
  errorId?: string;
  onBlur?: () => void;
  onChange: (v: unknown) => void;
}) {
  const tc = useTranslations("common");
  if (def.type === "select") {
    return (
      <Select value={(value as string) ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
        <SelectTrigger
          id={id}
          aria-invalid={invalid ? true : false}
          aria-describedby={errorId}
          onBlur={onBlur}
          className="w-full"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{tc("none")}</SelectItem>
          {(def.options ?? []).map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.color && <span className="size-2 rounded-full" style={{ backgroundColor: o.color }} />}
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  if (def.type === "multi_select") {
    const current = (value as string[] | null) ?? [];
    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            aria-describedby={errorId}
            onBlur={onBlur}
            className={cn(
              "flex min-h-9 w-full flex-wrap items-center gap-1 rounded-md border px-2.5 py-1.5 text-left text-sm hover:bg-muted/40",
              invalid && "border-destructive",
            )}
          >
            {current.length ? (
              current.map((v) => {
                const o = def.options?.find((x) => x.value === v);
                return <LabelChip key={v} label={{ id: 0, name: o?.label ?? v, color: o?.color ?? "#64748b" }} />;
              })
            ) : (
              <span className="text-muted-foreground">{tc("none")}</span>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-56 p-0" align="start">
          <Command>
            <CommandList>
              <CommandGroup>
                {(def.options ?? []).map((o) => {
                  const on = current.includes(o.value);
                  return (
                    <CommandItem key={o.value} value={o.label} onSelect={() => onChange(on ? current.filter((v) => v !== o.value) : [...current, o.value])}>
                      {o.color && <span className="size-2 rounded-full" style={{ backgroundColor: o.color }} />}
                      <span className="flex-1">{o.label}</span>
                      {on && <Check className="size-4" />}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    );
  }
  if (def.type === "user") {
    return (
      <div onBlur={onBlur} className={cn(invalid && "rounded-lg ring-1 ring-destructive")}>
        <UserPicker id={id} users={members} value={(value as number) ?? null} onChange={onChange} placeholder={tc("none")} />
      </div>
    );
  }
  const isNumber = def.type === "number";
  return (
    <Input
      id={id}
      type={def.type === "date" ? "date" : isNumber ? "number" : "text"}
      value={value == null ? "" : String(value)}
      aria-invalid={invalid ? true : false}
      aria-describedby={errorId}
      onBlur={onBlur}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw === "") return onChange(null);
        onChange(isNumber ? Number(raw) : raw);
      }}
    />
  );
}
