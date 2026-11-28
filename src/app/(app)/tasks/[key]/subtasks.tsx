"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Link2, ListTree, Loader2, Plus, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAppData } from "@/components/app-data";
import { DueDate } from "@/components/date-label";
import { StatusIcon } from "@/components/task-badges";
import { ParentTaskPicker } from "@/components/tasks/parent-task-picker";
import { UserPicker } from "@/components/user-picker";
import type { TaskMember } from "./task-detail";
import type { TaskDTO } from "@/server/services/tasks";
import { api } from "@/lib/api-client";
import { metaLabel } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

export function Subtasks({
  taskId,
  taskKey,
  projectKey,
  subtasks,
  members,
  editable,
}: {
  taskId: number;
  taskKey: string;
  projectKey: string;
  subtasks: TaskDTO[];
  members: TaskMember[];
  editable: boolean;
}) {
  const t = useTranslations("relations");
  const tAll = useTranslations();
  const router = useRouter();
  const apiError = useApiError();
  const { meta } = useAppData();
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [linking, setLinking] = useState(false);
  const [pending, setPending] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const done = subtasks.filter((s) => s.status.category === "done" || s.status.category === "cancelled").length;
  const pct = subtasks.length ? Math.round((done / subtasks.length) * 100) : 0;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const v = title.trim();
    if (!v) return;
    setPending(true);
    try {
      await api(`/tasks/${taskKey}/subtasks`, { body: { title: v } });
      setTitle("");
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  async function patchSubtask(subKey: string, body: Record<string, unknown>) {
    setBusyKey(subKey);
    try {
      await api(`/tasks/${subKey}`, { method: "PATCH", body });
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setBusyKey(null);
    }
  }

  if (!subtasks.length && !editable) return null;
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <ListTree className="size-4 text-muted-foreground" />
          {t("subtasks")}
        </h2>
        {subtasks.length > 0 && (
          <>
            <span className="text-xs text-muted-foreground tabular">{t("progress", { done, total: subtasks.length })}</span>
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-success" style={{ width: `${pct}%` }} />
            </div>
          </>
        )}
        {editable && (
          <div className="ms-auto flex items-center gap-3">
            {!linking && (
              <button
                type="button"
                onClick={() => setLinking(true)}
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <Link2 className="size-3.5" />
                {t("linkExistingSubtask")}
              </button>
            )}
            {!adding && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <Plus className="size-3.5" />
                {t("addSubtask")}
              </button>
            )}
          </div>
        )}
      </div>
      {subtasks.length > 0 && (
        <ul className="divide-y rounded-lg border bg-card">
          {subtasks.map((s) => {
            const closed = s.status.category === "done" || s.status.category === "cancelled";
            const busy = busyKey === s.key;
            return (
              <li key={s.id} className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted/40">
                {editable ? (
                  <Select
                    value={String(s.status.id)}
                    disabled={busy}
                    onValueChange={(v) => void patchSubtask(s.key, { statusId: Number(v) })}
                  >
                    <SelectTrigger
                      size="sm"
                      aria-label={`${s.key} status`}
                      className="h-7 w-auto shrink-0 border-transparent bg-transparent px-1.5 shadow-none hover:bg-muted"
                    >
                      <SelectValue>
                        <StatusIcon status={s.status} />
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {meta.statuses.map((st) => (
                        <SelectItem key={st.id} value={String(st.id)}>
                          <span className="flex items-center gap-2">
                            <StatusIcon status={st} />
                            <span>{metaLabel(tAll, "status", st)}</span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <StatusIcon status={s.status} />
                )}
                <Link href={`/tasks/${s.key}`} className="flex min-w-0 flex-1 items-center gap-2 py-1">
                  <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">{s.key}</span>
                  <span className={cn("min-w-0 flex-1 truncate", closed && "text-muted-foreground line-through")}>
                    {s.title}
                  </span>
                  {s.subtasks && (
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground tabular">
                      {s.subtasks.done}/{s.subtasks.total}
                    </span>
                  )}
                </Link>
                <DueDate date={s.dueDate} closed={closed} className="hidden shrink-0 text-xs sm:inline-flex" />
                <div className="shrink-0">
                  <UserPicker
                    users={members}
                    value={s.assignee?.id}
                    disabled={!editable || busy}
                    variant="ghost"
                    className="h-7 px-1.5"
                    onChange={(assigneeId) => void patchSubtask(s.key, { assigneeId })}
                  />
                </div>
                {editable && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy}
                    title={t("unlinkSubtask")}
                    aria-label={t("unlinkSubtask")}
                    className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                    onClick={() => void patchSubtask(s.key, { parentId: null })}
                  >
                    <Unlink className="size-3.5" />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!subtasks.length && !adding && !linking && editable && (
        <p className="text-sm text-muted-foreground">{t("noSubtasks")}</p>
      )}
      {linking && (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <ParentTaskPicker
              projectKeyOrId={projectKey}
              excludeTaskId={taskId}
              value={null}
              allowClear={false}
              placeholder={t("searchParent")}
              onChange={(picked) => {
                if (!picked) return;
                setLinking(false);
                void patchSubtask(picked.key, { parentId: taskId });
              }}
            />
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => setLinking(false)}>
            ×
          </Button>
        </div>
      )}
      {adding && (
        <form onSubmit={add} className="relative">
          <Input
            autoFocus
            value={title}
            disabled={pending}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && (setAdding(false), setTitle(""))}
            onBlur={() => !title.trim() && setAdding(false)}
            placeholder={t("subtaskPlaceholder")}
            className="h-8 pr-8"
          />
          {pending && <Loader2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
        </form>
      )}
    </section>
  );
}
