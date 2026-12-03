"use client";

import { useTranslations } from "next-intl";
import { AlertTriangle, Ban, Clock, ListTree } from "lucide-react";
import { DueDate } from "@/components/date-label";
import { LabelList } from "@/components/label-chip";
import { PriorityIcon, TypeIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { ViewTask } from "@/server/services/project-views";
import type { DependencyRiskReasonCode } from "@/server/services/tasks";
import { cn } from "@/lib/utils";

export const isClosed = (task: ViewTask) => task.status.category === "done" || task.status.category === "cancelled";

function riskReasonKey(code: DependencyRiskReasonCode) {
  if (code === "predecessor_overdue") return "riskReasons.predecessorOverdue";
  if (code === "predecessor_after_due") return "riskReasons.predecessorAfterDue";
  return "riskReasons.predecessorAfterStart";
}

/** Body of a board card / overlay. */
export function TaskCardBody({ task, hideSubtasks = false }: { task: ViewTask; hideSubtasks?: boolean }) {
  const t = useTranslations("views");
  const tr = useTranslations("relations");
  const closed = isClosed(task);
  const reasons = !closed && task.dependencyRisk?.atRisk ? task.dependencyRisk.reasons : [];
  const hasOverduePred = reasons.some((r) => r.reason === "predecessor_overdue");
  const firstRisk = reasons[0];

  return (
    <>
      {task.parent && (
        <p
          className="mb-1 truncate text-[11px] text-muted-foreground"
          title={`${task.parent.key} ${task.parent.title}`}
        >
          ↳ <span className="font-mono">{task.parent.key}</span> {task.parent.title}
        </p>
      )}
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <TypeIcon type={task.type} />
        <span className="font-mono">{task.key}</span>
        <span className="ms-auto">
          <PriorityIcon priority={task.priority} />
        </span>
      </div>
      <p className={cn("mt-1.5 line-clamp-3 text-sm leading-snug font-medium", closed && "text-muted-foreground line-through")}>{task.title}</p>
      {task.labels.length > 0 && <LabelList labels={task.labels} className="mt-2" />}
      {firstRisk && (
        <div
          className={cn(
            "mt-2 inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium",
            hasOverduePred
              ? "border-red-500/35 bg-red-500/10 text-red-700 dark:text-red-400"
              : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400",
          )}
          title={reasons
            .map((r) => `${r.key} · ${tr(riskReasonKey(r.reason))}${r.dueDate ? ` (${r.dueDate})` : ""}`)
            .join("\n")}
        >
          <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate font-mono">{firstRisk.key}</span>
          <span className="truncate">{tr(riskReasonKey(firstRisk.reason))}</span>
          {reasons.length > 1 && <span className="shrink-0 tabular">+{reasons.length - 1}</span>}
        </div>
      )}
      <div className="mt-2.5 flex items-center gap-2.5 text-xs text-muted-foreground">
        {task.dueDate && <DueDate date={task.dueDate} closed={closed} showIcon className="text-xs" />}
        {!hideSubtasks && task.subtasks && (
          <span
            className={cn("inline-flex items-center gap-1 tabular", task.subtasks.overdue > 0 && "text-destructive")}
            title={t("subtasks", task.subtasks)}
          >
            <ListTree className="size-3.5" aria-hidden="true" />
            <span aria-hidden="true">
              {task.subtasks.done}/{task.subtasks.total}
            </span>
            <span className="sr-only">{t("subtasks", task.subtasks)}</span>
          </span>
        )}
        {task.openBlockers > 0 && !closed && (
          <span className="inline-flex items-center gap-1 text-destructive" title={t("blocked", { count: task.openBlockers })}>
            <Ban className="size-3.5" aria-hidden="true" />
            <span aria-hidden="true">{task.openBlockers}</span>
            <span className="sr-only">{t("blocked", { count: task.openBlockers })}</span>
          </span>
        )}
        {task.loggedHours > 0 && (
          <span className="inline-flex items-center gap-1 tabular" title={t("logged", { hours: task.loggedHours })}>
            <Clock className="size-3.5" aria-hidden="true" />
            <span aria-hidden="true">{task.loggedHours}h</span>
            <span className="sr-only">{t("logged", { hours: task.loggedHours })}</span>
          </span>
        )}
        <UserAvatar user={task.assignee} size="xs" className="ms-auto" />
      </div>
    </>
  );
}
