"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ListTree, Loader2, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { DueDate } from "@/components/date-label";
import { StatusIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { TaskDTO } from "@/server/services/tasks";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

export function Subtasks({ taskKey, subtasks, editable }: { taskKey: string; subtasks: TaskDTO[]; editable: boolean }) {
  const t = useTranslations("relations");
  const router = useRouter();
  const apiError = useApiError();
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(false);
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

  if (!subtasks.length && !editable) return null;
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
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
        {editable && !adding && (
          <button type="button" onClick={() => setAdding(true)} className="ml-auto flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <Plus className="size-3.5" />
            {t("addSubtask")}
          </button>
        )}
      </div>
      {subtasks.length > 0 && (
        <ul className="divide-y rounded-lg border bg-card">
          {subtasks.map((s) => {
            const closed = s.status.category === "done" || s.status.category === "cancelled";
            return (
              <li key={s.id}>
                <Link href={`/tasks/${s.key}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted/60">
                  <StatusIcon status={s.status} />
                  <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">{s.key}</span>
                  <span className={cn("min-w-0 flex-1 truncate", closed && "text-muted-foreground line-through")}>{s.title}</span>
                  <DueDate date={s.dueDate} closed={closed} className="text-xs" />
                  <UserAvatar user={s.assignee} size="xs" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {!subtasks.length && !adding && editable && <p className="text-sm text-muted-foreground">{t("noSubtasks")}</p>}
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
