"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, Inbox, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DueDate } from "@/components/date-label";
import { EmptyState } from "@/components/empty-state";
import { PriorityIcon, StatusBadge, TypeIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { TaskDTO } from "@/server/services/tasks";
import { daysFromToday, metaLabel } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { useUrlState } from "./use-url-state";

type Props = {
  tasks: TaskDTO[];
  total: number;
  page: number;
  pageSize: number;
  scope: "assigned" | "created" | "reviewing" | "all";
  filtered: boolean;
  showProject?: boolean;
};

export function TaskTable({ tasks, total, page, pageSize, scope, filtered, showProject = true }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const { update, pending } = useUrlState();

  if (tasks.length === 0) {
    return (
      <EmptyState
        icon={filtered ? SearchX : Inbox}
        title={filtered ? t("tasks.empty.filtered") : undefined}
        description={filtered ? undefined : t(`tasks.empty.${scope}`)}
      />
    );
  }

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className={cn("space-y-3 transition-opacity", pending && "opacity-60")}>
      <div className="@container overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-24 ps-4">{t("tasks.columns.key")}</TableHead>
              <TableHead>{t("tasks.columns.title")}</TableHead>
              <TableHead className="hidden w-36 md:table-cell">{t("tasks.columns.status")}</TableHead>
              <TableHead className="hidden w-28 lg:table-cell">{t("tasks.columns.priority")}</TableHead>
              <TableHead className="hidden w-36 sm:table-cell">{t("tasks.columns.assignee")}</TableHead>
              <TableHead className="w-24">{t("tasks.columns.due")}</TableHead>
              <TableHead className="hidden w-32 pe-4 lg:table-cell">{t("tasks.columns.followUp")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="vx-stagger">
            {tasks.map((task) => {
              const closed = task.status.category === "done" || task.status.category === "cancelled";
              return (
                <TableRow
                  key={task.id}
                  className="cursor-pointer"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("a")) return;
                    router.push(`/tasks/${task.key}`);
                  }}
                >
                  <TableCell className="ps-4 font-mono text-xs text-muted-foreground">{task.key}</TableCell>
                  <TableCell className="max-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <TypeIcon type={task.type} />
                      <Link
                        href={`/tasks/${task.key}`}
                        className={cn("truncate font-medium hover:underline", closed && "text-muted-foreground line-through decoration-1")}
                      >
                        {task.title}
                      </Link>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground md:hidden">
                      <StatusBadge status={task.status} className="h-5 px-1.5 text-[11px]" />
                    </div>
                    {showProject && (
                      <p className="mt-0.5 hidden items-center gap-1.5 text-xs text-muted-foreground md:flex">
                        <span className="size-1.5 rounded-full" style={{ backgroundColor: task.project.color ?? "#6366f1" }} />
                        {task.project.name}
                      </p>
                    )}
                    {task.latestProgress && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground" title={task.latestProgress.summary}>{t("tasks.plan.latestProgress")}: {task.latestProgress.summary}</p>}
                    {!closed && task.waitingSince && <WaitingAge date={task.waitingSince} />}
                    {!closed && task.nextFollowUpDate && (
                      <p className="mt-0.5 text-xs lg:hidden">
                        <span className="me-1 text-muted-foreground">{t("tasks.columns.followUp")}:</span>
                        <DueDate date={task.nextFollowUpDate} />
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <StatusBadge status={task.status} />
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    {task.priority ? (
                      <span className="inline-flex items-center gap-1.5 text-sm">
                        <PriorityIcon priority={task.priority} />
                        {metaLabel(t, "priority", task.priority)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground/60">—</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <span className="flex min-w-0 items-center gap-2 text-sm">
                      <UserAvatar user={task.assignee} size="sm" />
                      <span className={cn("truncate", !task.assignee && "text-muted-foreground")}>
                        {task.assignee?.displayName ?? t("common.unassigned")}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell>
                    <DueDate date={task.dueDate} closed={closed} />
                  </TableCell>
                  <TableCell className="hidden pe-4 lg:table-cell">
                    <DueDate date={closed ? null : task.nextFollowUpDate} closed={closed} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span className="tabular">
          {total > pageSize ? t("common.pagination", { from, to, total }) : t("tasks.count", { count: total })}
        </span>
        {total > pageSize && (
          <div className="flex gap-1">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => update({ page: String(page - 1) }, { resetPage: false })}
            >
              <ChevronLeft />
              {t("common.previous")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={to >= total}
              onClick={() => update({ page: String(page + 1) }, { resetPage: false })}
            >
              {t("common.next")}
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function WaitingAge({ date }: { date: string }) {
  const t = useTranslations("tasks");
  const days = Math.max(0, -daysFromToday(date));
  return <p className="mt-0.5 text-xs text-muted-foreground">{t("waitingDays", { days })}</p>;
}
