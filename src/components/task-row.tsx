"use client";

import Link from "next/link";
import { DueDate } from "@/components/date-label";
import { PriorityIcon, StatusBadge, TypeIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { TaskDTO } from "@/server/services/tasks";
import { cn } from "@/lib/utils";

/** Compact task line used on the dashboard and project overview. */
export function TaskLine({ task, showProject = true }: { task: TaskDTO; showProject?: boolean }) {
  const closed = task.status.category === "done" || task.status.category === "cancelled";
  return (
    <Link
      href={`/tasks/${task.key}`}
      className="group flex min-w-0 items-center gap-2 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/60 sm:gap-3 sm:px-3"
    >
      <PriorityIcon priority={task.priority} />
      <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground sm:w-16">{task.key}</span>
      <TypeIcon type={task.type} className="hidden sm:block" />
      <span className={cn("min-w-0 flex-1 truncate text-sm", closed && "text-muted-foreground line-through")}>{task.title}</span>
      {showProject && (
        <span className="hidden items-center gap-1.5 text-xs text-muted-foreground md:inline-flex">
          <span className="size-1.5 rounded-full" style={{ backgroundColor: task.project.color ?? "#6366f1" }} />
          <span className="max-w-28 truncate">{task.project.name}</span>
        </span>
      )}
      <StatusBadge status={task.status} className="hidden sm:inline-flex" />
      <DueDate date={task.dueDate} closed={closed} className="shrink-0 justify-end text-xs sm:w-16" />
      <UserAvatar user={task.assignee} size="sm" />
    </Link>
  );
}
