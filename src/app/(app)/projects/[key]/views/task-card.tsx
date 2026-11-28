"use client";

import { useTranslations } from "next-intl";
import { Ban, Clock, ListTree } from "lucide-react";
import { DueDate } from "@/components/date-label";
import { LabelList } from "@/components/label-chip";
import { PriorityIcon, TypeIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { ViewTask } from "@/server/services/project-views";
import { cn } from "@/lib/utils";

export const isClosed = (task: ViewTask) => task.status.category === "done" || task.status.category === "cancelled";

/** Body of a board card / overlay. */
export function TaskCardBody({ task, hideSubtasks = false }: { task: ViewTask; hideSubtasks?: boolean }) {
  const t = useTranslations("views");
  const closed = isClosed(task);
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
