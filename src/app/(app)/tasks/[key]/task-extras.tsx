"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { Check, Clock, CornerLeftUp, Plus, Tag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAppData } from "@/components/app-data";
import { EmptyState } from "@/components/empty-state";
import { LabelChip, type LabelLike } from "@/components/label-chip";
import { UserAvatar } from "@/components/user-avatar";
import { UserPicker } from "@/components/user-picker";
import { WorkLogDialog } from "@/components/work-log-dialog";
import type { CustomFieldDef } from "@/server/services/custom-fields";
import type { WorkLogDTO } from "@/server/services/work-logs";
import { api } from "@/lib/api-client";
import { PROJECT_COLORS } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

const NONE = "__none__";
type Member = { id: number; username: string; displayName: string; avatarColor: string | null };

export function ParentLink({ parent }: { parent: { key: string; title: string } | null }) {
  const t = useTranslations("relations");
  if (!parent) return null;
  return (
    <Link href={`/tasks/${parent.key}`} className="flex w-fit max-w-full min-w-0 items-center gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground">
      <CornerLeftUp className="size-3.5" />
      <span>{t("parent")}:</span>
      <span className="font-mono">{parent.key}</span>
      <span className="min-w-0 truncate">{parent.title}</span>
    </Link>
  );
}

export function MilestoneField({
  value,
  milestones,
  disabled,
  onChange,
}: {
  value: number | null;
  milestones: { id: number; name: string; status: string }[];
  disabled?: boolean;
  onChange: (id: number | null) => void;
}) {
  const tc = useTranslations("common");
  return (
    <Select value={value ? String(value) : NONE} onValueChange={(v) => onChange(v === NONE ? null : Number(v))} disabled={disabled}>
      <SelectTrigger size="sm" className="w-full border-transparent shadow-none hover:bg-muted">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{tc("none")}</SelectItem>
        {milestones.map((m) => (
          <SelectItem key={m.id} value={String(m.id)} className={cn(m.status === "closed" && "text-muted-foreground")}>
            {m.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function LabelsField({
  taskKey,
  projectKey,
  value,
  available,
  editable,
}: {
  taskKey: string;
  projectKey: string;
  value: LabelLike[];
  available: (LabelLike & { projectId: number | null })[];
  editable: boolean;
}) {
  const t = useTranslations("labels");
  const router = useRouter();
  const apiError = useApiError();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState(value);
  const [source, setSource] = useState(value);
  if (source !== value) {
    setSource(value);
    setSelected(value);
  }

  async function save(next: LabelLike[]) {
    setSelected(next);
    try {
      await api(`/tasks/${taskKey}/labels`, { method: "PUT", body: { labelIds: next.map((l) => l.id) } });
      router.refresh();
    } catch (err) {
      apiError.show(err);
      setSelected(value);
    }
  }
  async function create() {
    const name = q.trim();
    if (!name) return;
    try {
      const color = PROJECT_COLORS[available.length % PROJECT_COLORS.length];
      const label = await api<LabelLike>(`/projects/${projectKey}/labels`, { body: { name, color } });
      setQ("");
      await save([...selected, label]);
    } catch (err) {
      apiError.show(err);
    }
  }
  const toggle = (l: LabelLike) => save(selected.some((s) => s.id === l.id) ? selected.filter((s) => s.id !== l.id) : [...selected, l]);
  const exact = available.some((l) => l.name.toLowerCase() === q.trim().toLowerCase());

  return (
    <div className="flex min-h-7 flex-wrap items-center gap-1 px-2.5 py-0.5">
      {selected.map((l) => (
        <LabelChip key={l.id} label={l} onRemove={editable ? () => toggle(l) : undefined} />
      ))}
      {!selected.length && !editable && <span className="text-muted-foreground">{t("none")}</span>}
      {editable && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" className="inline-flex h-5 items-center gap-1 rounded-full border border-dashed px-2 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-foreground">
              <Plus className="size-3" />
              {selected.length ? "" : t("add")}
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-0" align="start">
            <Command>
              <CommandInput value={q} onValueChange={setQ} placeholder={t("search")} />
              <CommandList>
                <CommandEmpty className="py-3 text-center text-xs text-muted-foreground">{t("empty")}</CommandEmpty>
                <CommandGroup>
                  {available.map((l) => {
                    const on = selected.some((s) => s.id === l.id);
                    return (
                      <CommandItem key={l.id} value={l.name} onSelect={() => toggle(l)}>
                        <span className="size-2.5 rounded-full" style={{ backgroundColor: l.color }} />
                        <span className="flex-1 truncate">{l.name}</span>
                        {l.projectId == null && <span className="text-[10px] text-muted-foreground">{t("global")}</span>}
                        {on && <Check className="size-4" />}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
                {q.trim() && !exact && (
                  <>
                    <CommandSeparator />
                    <CommandGroup>
                      <CommandItem value={`__create__${q}`} onSelect={create}>
                        <Tag className="size-4" />
                        {t("create", { name: q.trim() })}
                      </CommandItem>
                    </CommandGroup>
                  </>
                )}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

export function TimeSummary({ taskKey, logged, estimate, editable }: { taskKey: string; logged: number; estimate: number | null; editable: boolean }) {
  const t = useTranslations("workLogs");
  const [open, setOpen] = useState(false);
  const pct = estimate ? Math.min(100, Math.round((logged / estimate) * 100)) : 0;
  const over = estimate != null && logged > estimate;
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Clock className="size-4 text-muted-foreground" />
          {t("title")}
        </h2>
        {editable && (
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setOpen(true)}>
            <Plus />
            {t("log")}
          </Button>
        )}
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight tabular">{logged}h</p>
      {estimate ? (
        <>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", over ? "bg-destructive" : "bg-primary")} style={{ width: `${pct}%` }} />
          </div>
          <p className={cn("mt-1.5 text-xs tabular", over ? "text-destructive" : "text-muted-foreground")}>
            {over ? t("overEstimate", { hours: Math.round((logged - estimate) * 100) / 100 }) : t("ofEstimate", { logged, estimate })}
          </p>
        </>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">{t("loggedTotal", { hours: logged })}</p>
      )}
      {open && <WorkLogDialog open={open} onOpenChange={setOpen} taskKey={taskKey} />}
    </div>
  );
}

export function WorkLogList({ items, canManage }: { items: WorkLogDTO[]; canManage: boolean }) {
  const t = useTranslations("workLogs");
  const tc = useTranslations("common");
  const format = useFormatter();
  const { me } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  if (!items.length) return <EmptyState compact icon={Clock} description={t("empty")} />;
  const fmt = (d: string) => {
    const [y, m, day] = d.split("-").map(Number);
    return format.dateTime(new Date(y, m - 1, day), { dateStyle: "medium" });
  };
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {items.map((i) => (
        <li key={i.id} className="group flex items-start gap-3 px-3 py-2.5">
          <UserAvatar user={i.user} size="sm" className="mt-0.5" />
          <div className="min-w-0 flex-1 text-sm">
            <p>
              <span className="font-medium">{i.user.displayName}</span>
              <span className="ml-2 text-muted-foreground tabular">{fmt(i.workDate)}</span>
            </p>
            {i.note && <p className="mt-0.5 text-muted-foreground">{i.note}</p>}
          </div>
          <span className="shrink-0 text-sm font-semibold tabular">{i.hours}h</span>
          {(i.user.id === me.id || canManage) && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              aria-label={tc("delete")}
              onClick={async () => {
                if (!window.confirm(t("deleteConfirm"))) return;
                try {
                  await api(`/work-logs/${i.id}`, { method: "DELETE" });
                  toast.success(t("deleted"));
                  router.refresh();
                } catch (err) {
                  apiError.show(err);
                }
              }}
            >
              <Trash2 />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function CustomFieldsCard({
  taskKey,
  defs,
  values,
  members,
  editable,
}: {
  taskKey: string;
  defs: CustomFieldDef[];
  values: Record<string, unknown>;
  members: Member[];
  editable: boolean;
}) {
  const t = useTranslations("customFields");
  const tt = useTranslations("tasks");
  const router = useRouter();
  const apiError = useApiError();
  if (!defs.length) return null;
  const primaryDefs = defs.filter((def) => def.key !== "story_points" || def.required);
  const advancedDefs = defs.filter((def) => def.key === "story_points" && !def.required);

  async function set(key: string, value: unknown) {
    try {
      await api(`/tasks/${taskKey}/custom-fields`, { method: "PATCH", body: { values: { [key]: value } } });
      router.refresh();
    } catch (err) {
      apiError.show(err);
    }
  }

  const renderField = (def: CustomFieldDef) => (
    <div key={def.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 px-2 py-1.5">
      <dt className="truncate pl-2 text-muted-foreground" title={def.name}>
        {def.name}
        {def.required && <span className="ml-0.5 text-destructive" title={t("required")}>*</span>}
      </dt>
      <dd className="min-w-0">
        <CustomFieldInput key={JSON.stringify(values[def.key] ?? null)} def={def} value={values[def.key] ?? null} members={members} disabled={!editable} onChange={(v) => set(def.key, v)} />
      </dd>
    </div>
  );

  return (
    <div className="rounded-xl border bg-card">
      <h2 className="border-b px-4 py-3 text-sm font-medium">{t("title")}</h2>
      {primaryDefs.length > 0 && <dl className="divide-y text-sm">{primaryDefs.map(renderField)}</dl>}
      {advancedDefs.length > 0 && (
        <details className="border-t">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">{tt("moreFields")}</summary>
          <dl className="divide-y border-t text-sm">{advancedDefs.map(renderField)}</dl>
        </details>
      )}
    </div>
  );
}

const ghost = "h-7 border-transparent shadow-none hover:bg-muted dark:bg-transparent";

function CustomFieldInput({
  def,
  value,
  members,
  disabled,
  onChange,
}: {
  def: CustomFieldDef;
  value: unknown;
  members: Member[];
  disabled: boolean;
  onChange: (v: unknown) => void;
}) {
  const tc = useTranslations("common");
  if (def.type === "select") {
    return (
      <Select value={(value as string) ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)} disabled={disabled}>
        <SelectTrigger size="sm" className={cn("w-full", ghost)}>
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
        <PopoverTrigger asChild disabled={disabled}>
          <button type="button" className={cn("flex min-h-7 w-full flex-wrap items-center gap-1 rounded-md px-2.5 py-0.5 text-left hover:bg-muted", disabled && "pointer-events-none")}>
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
    return <UserPicker users={members} value={(value as number) ?? null} onChange={onChange} disabled={disabled} placeholder={tc("none")} variant="ghost" className="h-7" />;
  }
  const isNumber = def.type === "number";
  return (
    <Input
      type={def.type === "date" ? "date" : isNumber ? "number" : "text"}
      defaultValue={value == null ? "" : String(value)}
      disabled={disabled}
      placeholder="—"
      onBlur={(e) => {
        const raw = e.target.value.trim();
        const next = raw === "" ? null : isNumber ? Number(raw) : raw;
        if (isNumber && next !== null && Number.isNaN(next)) return;
        if (next !== value) onChange(next);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={ghost}
    />
  );
}
