"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LabelChip } from "@/components/label-chip";
import type { LabelDTO } from "@/server/services/labels";
import { api } from "@/lib/api-client";
import { PROJECT_COLORS } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

function Colors({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex gap-1">
      {PROJECT_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={c}
          onClick={() => onChange(c)}
          className={cn("flex size-5 items-center justify-center rounded-full ring-offset-1 ring-offset-background", value === c && "ring-2 ring-ring")}
          style={{ backgroundColor: c }}
        >
          {value === c && <Check className="size-3 text-white" />}
        </button>
      ))}
    </div>
  );
}

/** Project-scoped labels, shown under project settings. */
export function ProjectLabels({ projectKey, labels }: { projectKey: string; labels: LabelDTO[] }) {
  const t = useTranslations("labels");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const own = labels.filter((l) => l.projectId != null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(PROJECT_COLORS[1]);
  const [editing, setEditing] = useState<{ id: number; name: string; color: string } | null>(null);

  async function run(fn: () => Promise<unknown>, message?: string) {
    try {
      await fn();
      if (message) toast.success(message);
      router.refresh();
      return true;
    } catch (err) {
      apiError.show(err);
      return false;
    }
  }

  return (
    <section className="max-w-2xl space-y-3 rounded-xl border bg-card p-5">
      <div>
        <h2 className="font-medium">{t("manage")}</h2>
        <p className="text-sm text-muted-foreground">{t("project")}</p>
      </div>
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-center"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          if (await run(() => api(`/projects/${projectKey}/labels`, { body: { name: name.trim(), color } }), t("created"))) setName("");
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("add")} className="h-8 sm:max-w-48" />
        <Colors value={color} onChange={setColor} />
        <Button type="submit" size="sm" className="sm:ml-auto" disabled={!name.trim()}>
          <Plus />
          {t("add")}
        </Button>
      </form>
      {own.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {own.map((l) =>
            editing?.id === l.id ? (
              <li key={l.id} className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center">
                <Input value={editing.name} autoFocus onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="h-8 sm:max-w-48" />
                <Colors value={editing.color} onChange={(c) => setEditing({ ...editing, color: c })} />
                <div className="flex gap-1 sm:ml-auto">
                  <Button
                    size="sm"
                    onClick={async () => {
                      if (await run(() => api(`/labels/${l.id}`, { method: "PATCH", body: { name: editing.name.trim(), color: editing.color } }))) setEditing(null);
                    }}
                  >
                    {tc("save")}
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={tc("cancel")} onClick={() => setEditing(null)}>
                    <X />
                  </Button>
                </div>
              </li>
            ) : (
              <li key={l.id} className="flex items-center gap-3 px-3 py-2">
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
                      if (window.confirm(t("deleteConfirm", { name: l.name, count: l.usage ?? 0 }))) void run(() => api(`/labels/${l.id}`, { method: "DELETE" }));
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
    </section>
  );
}
