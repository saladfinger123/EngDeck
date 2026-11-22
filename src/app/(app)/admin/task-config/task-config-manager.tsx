"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Check, Loader2, Pencil, Plus, SlidersHorizontal, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAppData } from "@/components/app-data";
import { EmptyState } from "@/components/empty-state";
import { LabelChip } from "@/components/label-chip";
import { PriorityIcon, StatusIcon, TypeIcon } from "@/components/task-badges";
import type { LabelDTO } from "@/server/services/labels";
import type { ConfigItem } from "@/server/services/task-config";
import { api } from "@/lib/api-client";
import { metaLabel } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

type Kind = "statuses" | "types" | "priorities";
type Field = {
  id: number;
  projectId: number | null;
  key: string;
  name: string;
  type: "text" | "number" | "date" | "select" | "multi_select" | "user";
  options: { value: string; label: string; color?: string }[] | null;
  required: boolean;
  projectKey: string | null;
  projectName: string | null;
};

const PALETTE = ["#94a3b8", "#64748b", "#3b82f6", "#0ea5e9", "#6366f1", "#8b5cf6", "#ec4899", "#ef4444", "#f97316", "#f59e0b", "#eab308", "#10b981", "#14b8a6"];
const CATEGORIES = ["todo", "in_progress", "review", "done", "cancelled"] as const;
const FIELD_TYPES = ["text", "number", "date", "select", "multi_select", "user"] as const;
const NONE = "__none__";
const metaKind = { statuses: "status", types: "type", priorities: "priority" } as const;

function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {PALETTE.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={c}
          aria-pressed={value.toLowerCase() === c}
          onClick={() => onChange(c)}
          className={cn("flex size-6 items-center justify-center rounded-full ring-offset-2 ring-offset-background", value.toLowerCase() === c && "ring-2 ring-ring")}
          style={{ backgroundColor: c }}
        >
          {value.toLowerCase() === c && <Check className="size-3 text-white" />}
        </button>
      ))}
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="size-6 cursor-pointer rounded-full border bg-transparent p-0" aria-label="custom color" />
    </div>
  );
}

export function TaskConfigManager({
  tab,
  statuses,
  types,
  priorities,
  customFields,
  labels,
}: {
  tab: string;
  statuses: ConfigItem[];
  types: ConfigItem[];
  priorities: ConfigItem[];
  customFields: Field[];
  labels: LabelDTO[];
}) {
  const t = useTranslations("taskConfig");
  const [value, setValue] = useState(tab);
  return (
    <Tabs
      value={value}
      onValueChange={(v) => {
        setValue(v);
        window.history.replaceState(null, "", `?tab=${v}`);
      }}
    >
      <TabsList className="max-w-full overflow-x-auto">
        <TabsTrigger value="statuses">{t("tabs.statuses")}</TabsTrigger>
        <TabsTrigger value="types">{t("tabs.types")}</TabsTrigger>
        <TabsTrigger value="priorities">{t("tabs.priorities")}</TabsTrigger>
        <TabsTrigger value="customFields">{t("tabs.customFields")}</TabsTrigger>
        <TabsTrigger value="labels">{t("tabs.labels")}</TabsTrigger>
      </TabsList>
      <TabsContent value="statuses" className="pt-4">
        <MetaList kind="statuses" items={statuses} />
      </TabsContent>
      <TabsContent value="types" className="pt-4">
        <MetaList kind="types" items={types} />
      </TabsContent>
      <TabsContent value="priorities" className="pt-4">
        <p className="mb-3 text-sm text-muted-foreground">{t("priorityHint")}</p>
        <MetaList kind="priorities" items={priorities} />
      </TabsContent>
      <TabsContent value="customFields" className="pt-4">
        <FieldsList fields={customFields} />
      </TabsContent>
      <TabsContent value="labels" className="pt-4">
        <GlobalLabels labels={labels} />
      </TabsContent>
    </Tabs>
  );
}

function useRun() {
  const router = useRouter();
  const apiError = useApiError();
  return async (fn: () => Promise<unknown>, message?: string) => {
    try {
      await fn();
      if (message) toast.success(message);
      router.refresh();
      return true;
    } catch (err) {
      apiError.show(err);
      return false;
    }
  };
}

function MetaList({ kind, items }: { kind: Kind; items: ConfigItem[] }) {
  const t = useTranslations();
  const tt = useTranslations("taskConfig");
  const tc = useTranslations("common");
  const run = useRun();
  const [edit, setEdit] = useState<{ item: ConfigItem | null } | null>(null);
  const [remove, setRemove] = useState<ConfigItem | null>(null);

  const move = (index: number, dir: -1 | 1) => {
    const ids = items.map((i) => i.id);
    const j = index + dir;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    void run(() => api(`/config/${kind}/reorder`, { body: { ids } }));
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => setEdit({ item: null })}>
          <Plus />
          {tt("add")}
        </Button>
      </div>
      <ul className="divide-y rounded-xl border bg-card">
        {items.map((item, i) => (
          <li key={item.id} className="flex items-center gap-3 px-3 py-2.5">
            <div className="flex flex-col">
              <Button variant="ghost" size="icon-sm" className="size-5" disabled={i === 0} onClick={() => move(i, -1)} aria-label={tt("moveUp")}>
                <ArrowUp className="size-3" />
              </Button>
              <Button variant="ghost" size="icon-sm" className="size-5" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label={tt("moveDown")}>
                <ArrowDown className="size-3" />
              </Button>
            </div>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border" style={{ backgroundColor: `${item.color}14`, borderColor: `${item.color}40` }}>
              {kind === "statuses" && "category" in item && <StatusIcon status={item as ConfigItem & { category: string }} className="size-4" />}
              {kind === "types" && <TypeIcon type={item} className="size-4" />}
              {kind === "priorities" && "level" in item && <PriorityIcon priority={item as ConfigItem & { level: number }} />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm font-medium">
                <span className="truncate">{metaLabel(t, metaKind[kind], item)}</span>
                {item.isSystem && <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">{tt("builtIn")}</span>}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                <span className="font-mono">{item.key}</span>
                {"category" in item && ` · ${tt(`categories.${item.category as (typeof CATEGORIES)[number]}`)}`}
                {` · ${tt("usage", { count: item.usage })}`}
              </p>
            </div>
            <Button variant="ghost" size="icon-sm" aria-label={tc("edit")} onClick={() => setEdit({ item })}>
              <Pencil />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={tc("delete")} disabled={item.isSystem} onClick={() => setRemove(item)}>
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      {edit && <MetaDialog kind={kind} item={edit.item} onClose={() => setEdit(null)} />}
      {remove && <DeleteDialog kind={kind} item={remove} items={items} onClose={() => setRemove(null)} />}
    </div>
  );
}

function MetaDialog({ kind, item, onClose }: { kind: Kind; item: ConfigItem | null; onClose: () => void }) {
  const t = useTranslations();
  const tt = useTranslations("taskConfig");
  const tc = useTranslations("common");
  const run = useRun();
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({
    name: item ? (item.isSystem ? metaLabel(t, metaKind[kind], item) : item.name) : "",
    key: "",
    color: item?.color ?? PALETTE[2],
    category: (item && "category" in item ? item.category : "in_progress") as (typeof CATEGORIES)[number],
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const kindLabel = t(`kind.${kind}`);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setPending(true);
    const body: Record<string, unknown> = { color: form.color };
    if (!item?.isSystem) body.name = form.name.trim();
    if (kind === "statuses") body.category = form.category;
    if (!item && form.key.trim()) body.key = form.key.trim();
    const ok = await run(
      () => (item ? api(`/config/${kind}/${item.id}`, { method: "PATCH", body }) : api(`/config/${kind}`, { body: { name: form.name.trim(), ...body } })),
      item ? tt("updated") : tt("created"),
    );
    setPending(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{item ? tt("editTitle", { kind: kindLabel }) : tt("createTitle", { kind: kindLabel })}</DialogTitle>
        </DialogHeader>
        <form id="meta-form" onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="mf-name">{tt("name")}</Label>
            <Input id="mf-name" autoFocus value={form.name} disabled={item?.isSystem} onChange={(e) => set("name", e.target.value)} />
            {item?.isSystem && <p className="text-xs text-muted-foreground">{tt("builtInHint")}</p>}
          </div>
          {!item && (
            <div className="grid gap-2">
              <Label htmlFor="mf-key">
                {tt("key")} <span className="font-normal text-muted-foreground">({tc("optional")})</span>
              </Label>
              <Input id="mf-key" value={form.key} placeholder="e.g. blocked" className="font-mono" onChange={(e) => set("key", e.target.value.toLowerCase())} />
              <p className="text-xs text-muted-foreground">{tt("keyHint")}</p>
            </div>
          )}
          {kind === "statuses" && (
            <div className="grid gap-2">
              <Label>{tt("category")}</Label>
              <Select value={form.category} onValueChange={(v) => set("category", v as typeof form.category)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {tt(`categories.${c}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{tt("categoryHint")}</p>
            </div>
          )}
          <div className="grid gap-2">
            <Label>{tt("color")}</Label>
            <Swatches value={form.color} onChange={(c) => set("color", c)} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="meta-form" disabled={pending || !form.name.trim()}>
            {pending && <Loader2 className="animate-spin" />}
            {item ? tc("save") : tc("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ kind, item, items, onClose }: { kind: Kind; item: ConfigItem; items: ConfigItem[]; onClose: () => void }) {
  const t = useTranslations();
  const tt = useTranslations("taskConfig");
  const tc = useTranslations("common");
  const run = useRun();
  const others = items.filter((i) => i.id !== item.id);
  const needsReplacement = kind === "statuses" && item.usage > 0;
  const [replace, setReplace] = useState<string>(needsReplacement ? String(others[0]?.id ?? "") : NONE);
  const [pending, setPending] = useState(false);
  const name = metaLabel(t, metaKind[kind], item);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tt("deleteTitle", { name })}</DialogTitle>
          <DialogDescription>{tt("deleteBody", { count: item.usage })}</DialogDescription>
        </DialogHeader>
        {item.usage > 0 && (
          <div className="grid gap-2">
            <Label>{tt("replaceWith")}</Label>
            <Select value={replace} onValueChange={setReplace}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {!needsReplacement && <SelectItem value={NONE}>{tt("replaceNone")}</SelectItem>}
                {others.map((o) => (
                  <SelectItem key={o.id} value={String(o.id)}>
                    {metaLabel(t, metaKind[kind], o)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={async () => {
              setPending(true);
              const qs = replace && replace !== NONE ? `?replaceWith=${replace}` : "";
              const ok = await run(() => api(`/config/${kind}/${item.id}${qs}`, { method: "DELETE" }), tt("deleted"));
              setPending(false);
              if (ok) onClose();
            }}
          >
            {pending && <Loader2 className="animate-spin" />}
            {tc("delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FieldsList({ fields }: { fields: Field[] }) {
  const t = useTranslations();
  const tt = useTranslations("taskConfig");
  const tc = useTranslations("common");
  const run = useRun();
  const [edit, setEdit] = useState<{ field: Field | null } | null>(null);
  const move = (index: number, dir: -1 | 1) => {
    const ids = fields.map((f) => f.id);
    const j = index + dir;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    void run(() => api(`/config/custom-fields/reorder`, { body: { ids } }));
  };
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => setEdit({ field: null })}>
          <Plus />
          {tt("add")}
        </Button>
      </div>
      {fields.length === 0 ? (
        <EmptyState icon={SlidersHorizontal} description={tt("emptyFields")} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {fields.map((f, i) => (
            <li key={f.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="flex flex-col">
                <Button variant="ghost" size="icon-sm" className="size-5" disabled={i === 0} onClick={() => move(i, -1)} aria-label={tt("moveUp")}>
                  <ArrowUp className="size-3" />
                </Button>
                <Button variant="ghost" size="icon-sm" className="size-5" disabled={i === fields.length - 1} onClick={() => move(i, 1)} aria-label={tt("moveDown")}>
                  <ArrowDown className="size-3" />
                </Button>
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <span className="truncate">{f.name}</span>
                  {f.required && <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] font-normal text-destructive">{t("customFields.required")}</span>}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  <span className="font-mono">{f.key}</span> · {t(`customFields.types.${f.type}`)} · {f.projectName ?? tt("allProjects")}
                </p>
                {f.options && f.options.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {f.options.map((o) => (
                      <LabelChip key={o.value} label={{ id: 0, name: o.label, color: o.color ?? "#64748b" }} />
                    ))}
                  </div>
                )}
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={tc("edit")} onClick={() => setEdit({ field: f })}>
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tc("delete")}
                onClick={() => {
                  if (window.confirm(tt("deleteTitle", { name: f.name }))) void run(() => api(`/config/custom-fields/${f.id}`, { method: "DELETE" }), tt("deleted"));
                }}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {edit && <FieldDialog field={edit.field} onClose={() => setEdit(null)} />}
    </div>
  );
}

function FieldDialog({ field, onClose }: { field: Field | null; onClose: () => void }) {
  const t = useTranslations();
  const tt = useTranslations("taskConfig");
  const tc = useTranslations("common");
  const { projects } = useAppData();
  const run = useRun();
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({
    name: field?.name ?? "",
    key: "",
    type: (field?.type ?? "text") as Field["type"],
    projectId: field?.projectId ?? null,
    required: field?.required ?? false,
    options: field?.options ?? [],
  });
  const [option, setOption] = useState("");
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const choice = form.type === "select" || form.type === "multi_select";
  const invalid = !form.name.trim() || (choice && form.options.length === 0);

  function addOption() {
    const label = option.trim();
    if (!label || form.options.some((o) => o.label === label)) return;
    const value = label.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "_").replace(/^_|_$/g, "") || `opt_${form.options.length + 1}`;
    set("options", [...form.options, { value: form.options.some((o) => o.value === value) ? `${value}_${form.options.length + 1}` : value, label, color: PALETTE[(form.options.length * 3 + 2) % PALETTE.length] }]);
    setOption("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (invalid) return;
    setPending(true);
    const options = choice ? form.options : null;
    const ok = await run(
      () =>
        field
          ? api(`/config/custom-fields/${field.id}`, { method: "PATCH", body: { name: form.name.trim(), required: form.required, options } })
          : api(`/config/custom-fields`, {
              body: { name: form.name.trim(), key: form.key.trim() || undefined, type: form.type, projectId: form.projectId, required: form.required, options },
            }),
      field ? tt("updated") : tt("created"),
    );
    setPending(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{field ? tt("editTitle", { kind: t("kind.customFields") }) : tt("createTitle", { kind: t("kind.customFields") })}</DialogTitle>
        </DialogHeader>
        <form id="field-form" onSubmit={submit} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="cf-name">{tt("name")}</Label>
              <Input id="cf-name" autoFocus value={form.name} onChange={(e) => set("name", e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label>{tt("fieldType")}</Label>
              <Select value={form.type} disabled={!!field} onValueChange={(v) => set("type", v as Field["type"])}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FIELD_TYPES.map((ft) => (
                    <SelectItem key={ft} value={ft}>
                      {t(`customFields.types.${ft}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {!field && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="cf-key">
                  {tt("key")} <span className="font-normal text-muted-foreground">({tc("optional")})</span>
                </Label>
                <Input id="cf-key" value={form.key} className="font-mono" placeholder="e.g. story_points" onChange={(e) => set("key", e.target.value.toLowerCase())} />
              </div>
              <div className="grid gap-2">
                <Label>{tt("scope")}</Label>
                <Select value={form.projectId ? String(form.projectId) : NONE} onValueChange={(v) => set("projectId", v === NONE ? null : Number(v))}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{tt("allProjects")}</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        <span className="size-2 rounded-full" style={{ backgroundColor: p.color ?? "#6366f1" }} />
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          {choice && (
            <div className="grid gap-2">
              <Label>{tt("options")}</Label>
              <div className="flex flex-wrap gap-1.5">
                {form.options.map((o) => (
                  <span key={o.value} className="inline-flex items-center gap-1">
                    <LabelChip label={{ id: 0, name: o.label, color: o.color ?? "#64748b" }} onRemove={() => set("options", form.options.filter((x) => x.value !== o.value))} />
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  value={option}
                  placeholder={tt("optionPlaceholder")}
                  onChange={(e) => setOption(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addOption();
                    }
                  }}
                />
                <Button type="button" variant="outline" onClick={addOption} disabled={!option.trim()}>
                  <Plus />
                  {tt("addOption")}
                </Button>
              </div>
            </div>
          )}
          <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
            <span>
              <span className="block text-sm font-medium">{t("customFields.required")}</span>
              <span className="block text-xs text-muted-foreground">{tt("requiredHint")}</span>
            </span>
            <Switch checked={form.required} onCheckedChange={(v) => set("required", v)} />
          </label>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="field-form" disabled={pending || invalid}>
            {pending && <Loader2 className="animate-spin" />}
            {field ? tc("save") : tc("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GlobalLabels({ labels }: { labels: LabelDTO[] }) {
  const t = useTranslations("labels");
  const tt = useTranslations("taskConfig");
  const tc = useTranslations("common");
  const run = useRun();
  const [name, setName] = useState("");
  const [color, setColor] = useState(PALETTE[6]);
  const [editing, setEditing] = useState<{ id: number; name: string; color: string } | null>(null);

  return (
    <div className="space-y-3">
      <form
        className="flex flex-col gap-3 rounded-xl border bg-card p-3 sm:flex-row sm:items-center"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          if (await run(() => api("/labels", { body: { name: name.trim(), color } }), t("created"))) setName("");
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("add")} className="sm:max-w-56" />
        <Swatches value={color} onChange={setColor} />
        <Button type="submit" className="sm:ml-auto" disabled={!name.trim()}>
          <Plus />
          {tt("add")}
        </Button>
      </form>
      {labels.length === 0 ? (
        <EmptyState compact description={t("empty")} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {labels.map((l) =>
            editing?.id === l.id ? (
              <li key={l.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center">
                <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="h-8 sm:max-w-56" autoFocus />
                <Swatches value={editing.color} onChange={(c) => setEditing({ ...editing, color: c })} />
                <div className="flex gap-1 sm:ml-auto">
                  <Button
                    size="sm"
                    onClick={async () => {
                      if (await run(() => api(`/labels/${l.id}`, { method: "PATCH", body: { name: editing.name.trim(), color: editing.color } }), tt("updated"))) setEditing(null);
                    }}
                  >
                    {tc("save")}
                  </Button>
                  <Button size="icon-sm" variant="ghost" onClick={() => setEditing(null)} aria-label={tc("cancel")}>
                    <X />
                  </Button>
                </div>
              </li>
            ) : (
              <li key={l.id} className="flex items-center gap-3 px-3 py-2.5">
                <LabelChip label={l} />
                <span className="text-xs text-muted-foreground">{t("usage", { count: l.usage ?? 0 })}</span>
                <span className="ml-auto flex gap-1">
                  <Button variant="ghost" size="icon-sm" aria-label={tc("edit")} onClick={() => setEditing({ id: l.id, name: l.name, color: l.color })}>
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={tc("delete")}
                    onClick={() => {
                      if (window.confirm(t("deleteConfirm", { name: l.name, count: l.usage ?? 0 }))) void run(() => api(`/labels/${l.id}`, { method: "DELETE" }), tt("deleted"));
                    }}
                  >
                    <Trash2 />
                  </Button>
                </span>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
