"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Ban, GitBranch, Link2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge } from "@/components/task-badges";
import { TaskSearchPicker } from "@/components/task-search-picker";
import { UserAvatar } from "@/components/user-avatar";
import type { DependenciesDTO } from "@/server/services/task-relations";
import type { TaskDTO } from "@/server/services/tasks";
import { api, ApiClientError } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type Relation = "blocked_by" | "blocks" | "relates";

export function Dependencies({ task, deps, editable }: { task: TaskDTO; deps: DependenciesDTO; editable: boolean }) {
  const t = useTranslations("relations");
  const router = useRouter();
  const apiError = useApiError();
  const [relation, setRelation] = useState<Relation>("blocked_by");
  const linked = [...deps.blockedBy, ...deps.blocks, ...deps.related].map((x) => x.id);
  const openBlockers = deps.blockedBy.filter((x) => x.status.category !== "done" && x.status.category !== "cancelled").length;
  const total = linked.length;

  async function add(other: TaskDTO) {
    try {
      await api(`/tasks/${task.key}/dependencies`, { body: { task: other.id, relation } });
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "bad_request") toast.error(err.message);
      else apiError.show(err);
    }
  }
  async function remove(other: TaskDTO) {
    try {
      await api(`/tasks/${task.key}/dependencies/${other.id}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      apiError.show(err);
    }
  }

  if (!total && !editable) return null;
  const groups: [string, TaskDTO[]][] = [
    [t("blockedBy"), deps.blockedBy],
    [t("blocks"), deps.blocks],
    [t("related"), deps.related],
  ];
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <GitBranch className="size-4 text-muted-foreground" />
          {t("dependencies")}
        </h2>
        {openBlockers > 0 && (
          <span className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">
            <Ban className="size-3" />
            {t("blockedNotice", { count: openBlockers })}
          </span>
        )}
        {editable && (
          <div className="ml-auto flex items-center gap-1">
            <Select value={relation} onValueChange={(v) => setRelation(v as Relation)}>
              <SelectTrigger size="sm" className="h-7 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="blocked_by">{t("blockedBy")}</SelectItem>
                <SelectItem value="blocks">{t("blocks")}</SelectItem>
                <SelectItem value="relates">{t("related")}</SelectItem>
              </SelectContent>
            </Select>
            <TaskSearchPicker onPick={add} exclude={[task.id, ...linked]}>
              <Button variant="outline" size="sm" className="h-7 text-xs">
                <Plus />
                {t("add")}
              </Button>
            </TaskSearchPicker>
          </div>
        )}
      </div>
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noDependencies")}</p>
      ) : (
        <div className="space-y-3 rounded-lg border bg-card p-3">
          {groups
            .filter(([, list]) => list.length)
            .map(([label, list]) => (
              <div key={label}>
                <p className="mb-1 text-xs font-medium text-muted-foreground">{label}</p>
                <ul className="space-y-0.5">
                  {list.map((o) => {
                    const closed = o.status.category === "done" || o.status.category === "cancelled";
                    return (
                      <li key={o.id} className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted/60">
                        <Link2 className="size-3.5 shrink-0 text-muted-foreground" />
                        <Link href={`/tasks/${o.key}`} className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                          <span className="shrink-0 font-mono text-xs text-muted-foreground">{o.key}</span>
                          <span className={cn("truncate", closed && "text-muted-foreground line-through")}>{o.title}</span>
                        </Link>
                        <StatusBadge status={o.status} className="hidden sm:inline-flex" />
                        <UserAvatar user={o.assignee} size="xs" />
                        {editable && (
                          <Button variant="ghost" size="icon-sm" className="size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={t("remove")} onClick={() => remove(o)}>
                            <X />
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}
