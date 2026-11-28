"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { DueDate } from "@/components/date-label";
import { PriorityIcon, StatusBadge, TypeIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { TaskDTO } from "@/server/services/tasks";
import { daysFromToday } from "@/lib/labels";
import { cn } from "@/lib/utils";

/** Two-row compact task line used on the dashboard queues and project overview. */
export function TaskLine({
  task,
  showProject = true,
  dateMode = "due",
}: {
  task: TaskDTO;
  showProject?: boolean;
  dateMode?: "due" | "followUp";
}) {
  const t = useTranslations("tasks");
  const closed = task.status.category === "done" || task.status.category === "cancelled";
  const activeDate = dateMode === "followUp" ? task.nextFollowUpDate : task.dueDate;
  const waitingDays = !closed && task.waitingSince ? Math.max(0, -daysFromToday(task.waitingSince)) : null;

  return (
    <Link
      href={`/tasks/${task.key}`}
      className="group block min-w-0 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted/60"
    >
      <div className="flex min-w-0 items-start gap-2">
        <PriorityIcon priority={task.priority} className="mt-0.5 shrink-0" />
        <span
          className="mt-0.5 inline-flex shrink-0 items-center gap-1.5 font-mono text-xs text-muted-foreground"
          title={showProject ? task.project.name : undefined}
        >
          {showProject && (
            <span
              className="size-1.5 rounded-full"
              style={{ backgroundColor: task.project.color ?? "#6366f1" }}
              aria-hidden="true"
            />
          )}
          {task.key}
        </span>
        <span
          title={task.title}
          className={cn(
            "min-w-0 flex-1 line-clamp-2 text-sm font-medium leading-snug text-foreground",
            closed && "text-muted-foreground line-through",
          )}
        >
          {task.title}
        </span>
      </div>
      <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 ps-6 text-xs">
        <StatusBadge status={task.status} />
        <TypeIcon type={task.type} />
        {activeDate && <DueDate date={activeDate} closed={closed} showIcon className="text-xs" />}
        {task.waitingOn && (
          <span
            className="inline-block max-w-full sm:max-w-[26rem] truncate align-middle rounded-md border border-border bg-secondary px-2 py-0.5 text-xs leading-4 text-secondary-foreground"
            title={task.waitingOn}
          >
            {task.waitingOn}
          </span>
        )}
        {waitingDays !== null && (
          <span className="text-xs text-muted-foreground tabular">{t("waitingDays", { days: waitingDays })}</span>
        )}
        {task.assignee && (
          <span className="ms-auto inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <UserAvatar user={task.assignee} size="xs" />
            <span className="hidden sm:inline">{task.assignee.displayName}</span>
          </span>
        )}
      </div>
    </Link>
  );
}
