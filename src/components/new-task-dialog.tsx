"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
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
import { LabelChip, type LabelLike } from "@/components/label-chip";
import { MetaSelect } from "@/components/meta-select";
import { UserPicker } from "@/components/user-picker";
import type { CustomFieldDef } from "@/server/services/custom-fields";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

type Defaults = { projectId?: number; statusId?: number };
const Ctx = createContext<(d?: Defaults) => void>(() => {});
export const useNewTask = () => useContext(Ctx);

export function NewTaskProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ open: boolean; defaults: Defaults; nonce: number }>({ open: false, defaults: {}, nonce: 0 });
  const open = useCallback((defaults: Defaults = {}) => setState((s) => ({ open: true, defaults, nonce: s.nonce + 1 })), []);
  return (
    <Ctx.Provider value={open}>
      {children}
      <NewTaskDialog
        key={state.nonce}
        open={state.open}
        defaults={state.defaults}
        onOpenChange={(o) => setState((s) => ({ ...s, open: o }))}
      />
    </Ctx.Provider>
  );
}

type LabelOpt = LabelLike & { projectId: number | null };

function NewTaskDialog({ open, defaults, onOpenChange }: { open: boolean; defaults: Defaults; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations("tasks");
  const tc = useTranslations("common");
  const tcf = useTranslations("customFields");
  const { projects, meta, me } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const defaultPriority = meta.priorities.find((p) => p.key === "medium")?.id ?? null;
  const defaultType = meta.types.find((type) => type.key === "coordination")?.id ?? meta.types[0]?.id ?? null;
  const [form, setForm] = useState({
    projectId: defaults.projectId ?? projects[0]?.id ?? null,
    statusId: defaults.statusId ?? null,
    title: "",
    description: "",
    typeId: defaultType as number | null,
    priorityId: defaultPriority as number | null,
    assigneeId: me.id as number | null,
    reviewerId: null as number | null,
    startDate: "",
    dueDate: "",
    waitingSince: "",
    nextFollowUpDate: "",
    nextAction: "",
    waitingOn: "",
    completionCriteria: "",
  });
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
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const cancelClosure = () => {
    setClosureOpen(false);
    set("statusId", meta.statuses.find((status) => status.category === "todo")?.id ?? null);
    setClosureResult("");
    setClosureUrl("");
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
        setForm((f) => ({
          ...f,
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

  const missingRequired = fieldDefs.filter((d) => {
    if (!d.required) return false;
    const v = customValues[d.key];
    return v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) return setTitleError(true);
    if (!form.projectId || dateError) return;
    if (missingRequired.length) {
      toast.error(tcf("requiredMissing", { name: missingRequired[0].name }));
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
          waitingOn: form.waitingOn.trim() || null,
          completionCriteria: form.completionCriteria.trim() || null,
          ...(isClosed ? { closure: { result: closureResult.trim(), evidence: closureUrl.trim() ? [{ kind: "url", url: closureUrl.trim(), label: closureUrl.trim() }] : [] } } : {}),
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
      onOpenChange(false);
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
  const selectedStatus = meta.statuses.find((status) => status.id === form.statusId);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("new.title")}</DialogTitle>
          <DialogDescription>{t("new.description")}</DialogDescription>
        </DialogHeader>
        {projects.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{t("new.noProjects")}</p>
        ) : (
          <form id="new-task" onSubmit={submit} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="nt-title">{t("fields.title")}</Label>
              <Input
                id="nt-title"
                autoFocus
                value={form.title}
                aria-invalid={titleError}
                onChange={(e) => {
                  set("title", e.target.value);
                  setTitleError(false);
                }}
                placeholder={t("fields.titlePlaceholder")}
              />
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
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>{t("fields.project")}</Label>
                <Select value={form.projectId ? String(form.projectId) : undefined} onValueChange={(v) => set("projectId", Number(v))}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        <span className="size-2 rounded-full" style={{ backgroundColor: p.color ?? "#6366f1" }} />
                        <span className="font-mono text-xs text-muted-foreground">{p.key}</span>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>{t("fields.status")}</Label>
                <MetaSelect kind="status" value={form.statusId} onChange={(v) => {
                  set("statusId", v);
                  const category = meta.statuses.find((status) => status.id === v)?.category;
                  if (category === "done" || category === "cancelled") setClosureOpen(true);
                  else { setClosureResult(""); setClosureUrl(""); }
                }} />
              </div>
              <div className="grid gap-2">
                <Label>{t("fields.type")}</Label>
                <MetaSelect kind="type" value={form.typeId} onChange={(v) => set("typeId", v)} />
              </div>
              <div className="grid gap-2">
                <Label>{t("fields.assignee")}</Label>
                <UserPicker users={members} value={form.assigneeId} onChange={(v) => set("assigneeId", v)} />
              </div>
              <div className="grid gap-2">
                <Label>{t("fields.reviewer")}</Label>
                <UserPicker users={members} value={form.reviewerId} onChange={(v) => set("reviewerId", v)} placeholder={tc("none")} />
              </div>
              <div className="grid gap-2">
                <Label>{t("fields.priority")}</Label>
                <MetaSelect kind="priority" value={form.priorityId} onChange={(v) => set("priorityId", v)} allowNone />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:col-span-2">
                <div className="grid gap-2">
                  <Label htmlFor="nt-start">{t("fields.startDate")}</Label>
                  <Input id="nt-start" type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="nt-due">{t("fields.dueDate")}</Label>
                  <Input
                    id="nt-due"
                    type="date"
                    value={form.dueDate}
                    aria-invalid={dateError}
                    onChange={(e) => set("dueDate", e.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="nt-next-action">{t("fields.nextAction")}</Label>
                <Input id="nt-next-action" value={form.nextAction} maxLength={500} onChange={(e) => set("nextAction", e.target.value)} />
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="nt-waiting-on">{t("fields.waitingOn")}</Label>
                <Input id="nt-waiting-on" value={form.waitingOn} maxLength={200} onChange={(e) => set("waitingOn", e.target.value)} />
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
              {stageDef && (
                <div className="grid gap-2 sm:col-span-2">
                  <Label>{stageDef.name}</Label>
                  <NewCustomFieldInput def={stageDef} value={customValues[stageDef.key] ?? null} members={members} onChange={(v) => setCustomValues((c) => ({ ...c, [stageDef.key]: v }))} />
                </div>
              )}
            </div>

            {showExtras && (
              <div className="grid gap-3 rounded-lg border p-3">
                <p className="text-xs font-medium text-muted-foreground">{t("new.more")}</p>
                {labels.length > 0 && (
                  <div className="grid gap-2">
                    <Label>{t("new.labels")}</Label>
                    <LabelMultiSelect
                      options={labels}
                      value={selectedLabels}
                      onChange={setSelectedLabels}
                      placeholder={t("new.labelsPlaceholder")}
                    />
                  </div>
                )}
                {primaryDefs.length > 0 && (
                  <div className="grid gap-3">
                    <Label>{t("new.customFields")}</Label>
                    {primaryDefs.map((def) => (
                      <div key={def.id} className="grid gap-1.5 sm:grid-cols-[7rem_minmax(0,1fr)] sm:items-center">
                        <span className="truncate text-sm text-muted-foreground" title={def.name}>
                          {def.name}
                          {def.required && <span className="ml-0.5 text-destructive">*</span>}
                        </span>
                        <NewCustomFieldInput
                          def={def}
                          value={customValues[def.key] ?? null}
                          members={members}
                          onChange={(v) => setCustomValues((c) => ({ ...c, [def.key]: v }))}
                        />
                      </div>
                    ))}
                  </div>
                )}
                {advancedDefs.length > 0 && (
                  <details className="rounded-md border px-3 py-2">
                    <summary className="cursor-pointer text-sm font-medium">{t("moreFields")}</summary>
                    <div className="mt-3 grid gap-3">
                      {advancedDefs.map((def) => (
                        <div key={def.id} className="grid gap-1.5 sm:grid-cols-[7rem_minmax(0,1fr)] sm:items-center">
                          <span className="truncate text-sm text-muted-foreground" title={def.name}>{def.name}</span>
                          <NewCustomFieldInput def={def} value={customValues[def.key] ?? null} members={members} onChange={(v) => setCustomValues((c) => ({ ...c, [def.key]: v }))} />
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="new-task" disabled={pending || projects.length === 0}>
            {pending && <Loader2 className="animate-spin" />}
            {pending ? tc("creating") : t("new.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
      <Dialog open={closureOpen} onOpenChange={(open) => open ? setClosureOpen(true) : cancelClosure()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(`closures.${selectedStatus?.category === "cancelled" ? "cancelTitle" : "doneTitle"}`)}</DialogTitle>
            <DialogDescription>{t("closures.description")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5"><Label htmlFor="nt-closure-result">{t("closures.result")}</Label><Textarea id="nt-closure-result" value={closureResult} onChange={(e) => setClosureResult(e.target.value)} rows={4} /></div>
            <div className="grid gap-1.5"><Label htmlFor="nt-closure-url">{t("closures.urlEvidence")}</Label><Input id="nt-closure-url" type="url" value={closureUrl} onChange={(e) => setClosureUrl(e.target.value)} placeholder="https://" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={cancelClosure}>{tc("cancel")}</Button>
            <Button disabled={!closureResult.trim()} onClick={() => setClosureOpen(false)}>{t("closures.submit")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

function LabelMultiSelect({
  options,
  value,
  onChange,
  placeholder,
}: {
  options: LabelOpt[];
  value: number[];
  onChange: (ids: number[]) => void;
  placeholder: string;
}) {
  const selected = options.filter((o) => value.includes(o.id));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="flex min-h-9 w-full flex-wrap items-center gap-1 rounded-md border bg-transparent px-2.5 py-1.5 text-left text-sm hover:bg-muted/40">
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
  def,
  value,
  members,
  onChange,
}: {
  def: CustomFieldDef;
  value: unknown;
  members: PickerUser[];
  onChange: (v: unknown) => void;
}) {
  const tc = useTranslations("common");
  if (def.type === "select") {
    return (
      <Select value={(value as string) ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
        <SelectTrigger className="w-full">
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
          <button type="button" className="flex min-h-9 w-full flex-wrap items-center gap-1 rounded-md border px-2.5 py-1.5 text-left text-sm hover:bg-muted/40">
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
    return <UserPicker users={members} value={(value as number) ?? null} onChange={onChange} placeholder={tc("none")} />;
  }
  const isNumber = def.type === "number";
  return (
    <Input
      type={def.type === "date" ? "date" : isNumber ? "number" : "text"}
      value={value == null ? "" : String(value)}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw === "") return onChange(null);
        onChange(isNumber ? Number(raw) : raw);
      }}
      className={cn(def.required && value == null && "border-destructive/40")}
    />
  );
}
