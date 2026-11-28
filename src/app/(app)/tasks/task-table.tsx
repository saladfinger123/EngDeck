"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown, ChevronLeft, ChevronRight, Download, Inbox, ListTree, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DueDate } from "@/components/date-label";
import { EmptyState } from "@/components/empty-state";
import { TaskBulkBar } from "@/components/import-tasks-dialog";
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
  const locale = useLocale();
  const router = useRouter();
  const { params, update, pending } = useUrlState();
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [groupByParent, setGroupByParent] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());

  const rows = useMemo(() => {
    if (!groupByParent) return tasks.map((task) => ({ task, depth: 0, hasChildren: false }));
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const children = new Map<number, TaskDTO[]>();
    for (const t of tasks) {
      if (t.parentId != null && byId.has(t.parentId) && t.parentId !== t.id) {
        const g = children.get(t.parentId) ?? [];
        g.push(t);
        children.set(t.parentId, g);
      }
    }
    const out: { task: TaskDTO; depth: number; hasChildren: boolean }[] = [];
    const seen = new Set<number>();
    const visit = (t: TaskDTO, depth: number, hidden: boolean) => {
      if (seen.has(t.id)) return;
      seen.add(t.id);
      const kids = children.get(t.id) ?? [];
      if (!hidden) out.push({ task: t, depth, hasChildren: kids.length > 0 });
      for (const c of kids) visit(c, depth + 1, hidden || collapsed.has(t.id));
    };
    for (const t of tasks) {
      if (t.parentId == null || !byId.has(t.parentId)) visit(t, 0, false);
    }
    for (const t of tasks) visit(t, 0, false);
    return out;
  }, [tasks, groupByParent, collapsed]);

  const pageIds = useMemo(() => rows.map((r) => r.task.id), [rows]);
  const selectedList = useMemo(() => pageIds.filter((id) => selectedIds.has(id)), [pageIds, selectedIds]);
  const allOnPage = pageIds.length > 0 && selectedList.length === pageIds.length;
  const someOnPage = selectedList.length > 0 && !allOnPage;

  const exportParams = new URLSearchParams(params.toString());
  exportParams.delete("page");
  exportParams.delete("pageSize");
  if (!exportParams.get("scope")) exportParams.set("scope", scope);
  exportParams.set("locale", locale);
  const exportHref = `/api/v1/tasks/export?${exportParams.toString()}`;

  function toggleAll() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPage) {
        for (const id of pageIds) next.delete(id);
      } else {
        for (const id of pageIds) next.add(id);
      }
      return next;
    });
  }

  function toggleOne(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (tasks.length === 0) {
    return (
      <div className="space-y-3">
        <div className="flex justify-end">
          <Button variant="outline" size="sm" asChild>
            <a href={exportHref} download>
              <Download className="size-4" />
              {t("tasks.excel.export")}
            </a>
          </Button>
        </div>
        <EmptyState
          icon={filtered ? SearchX : Inbox}
          title={filtered ? t("tasks.empty.filtered") : undefined}
          description={filtered ? undefined : t(`tasks.empty.${scope}`)}
        />
      </div>
    );
  }

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className={cn("space-y-3 transition-opacity", pending && "opacity-60")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant={groupByParent ? "secondary" : "outline"}
          size="sm"
          aria-pressed={groupByParent}
          onClick={() => setGroupByParent((v) => !v)}
        >
          <ListTree className="size-4" />
          {t("tasks.table.hierarchy")}
        </Button>
        <Button variant="outline" size="sm" asChild>
          <a href={exportHref} download>
            <Download className="size-4" />
            {t("tasks.excel.export")}
          </a>
        </Button>
      </div>
      {selectedList.length > 0 && (
        <TaskBulkBar
          selectedIds={selectedList}
          projectKey={params.get("project") ?? undefined}
          onClear={() => setSelectedIds(new Set())}
          onDone={() => setSelectedIds(new Set())}
        />
      )}
      <div className="@container overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10 ps-4">
                <input
                  type="checkbox"
                  aria-label={t("tasks.bulk.selectAll")}
                  checked={allOnPage}
                  ref={(el) => {
                    if (el) el.indeterminate = someOnPage;
                  }}
                  onChange={toggleAll}
                  className="size-4 cursor-pointer rounded border-input accent-primary"
                />
              </TableHead>
              <TableHead className="w-24 ps-2">{t("tasks.columns.key")}</TableHead>
              <TableHead>{t("tasks.columns.title")}</TableHead>
              <TableHead className="hidden w-36 md:table-cell">{t("tasks.columns.status")}</TableHead>
              <TableHead className="hidden w-28 lg:table-cell">{t("tasks.columns.priority")}</TableHead>
              <TableHead className="hidden w-36 sm:table-cell">{t("tasks.columns.assignee")}</TableHead>
              <TableHead className="w-24">{t("tasks.columns.due")}</TableHead>
              <TableHead className="hidden w-32 pe-4 lg:table-cell">{t("tasks.columns.followUp")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="vx-stagger">
            {rows.map(({ task, depth, hasChildren }) => {
              const closed = task.status.category === "done" || task.status.category === "cancelled";
              const checked = selectedIds.has(task.id);
              return (
                <TableRow
                  key={task.id}
                  data-selected={checked ? "true" : undefined}
                  className={cn("cursor-pointer", checked && "bg-primary/5")}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("a, button, input, label")) return;
                    router.push(`/tasks/${task.key}`);
                  }}
                >
                  <TableCell className="ps-4" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={t("tasks.bulk.selectRow", { key: task.key })}
                      checked={checked}
                      onChange={() => toggleOne(task.id)}
                      className="size-4 cursor-pointer rounded border-input accent-primary"
                    />
                  </TableCell>
                  <TableCell className="ps-2 font-mono text-xs text-muted-foreground">{task.key}</TableCell>
                  <TableCell className="max-w-0">
                    <div className="flex min-w-0 items-center gap-1.5" style={groupByParent && depth > 0 ? { paddingInlineStart: Math.min(depth, 4) * 16 } : undefined}>
                      {groupByParent && (hasChildren ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCollapsed((prev) => {
                              const next = new Set(prev);
                              if (next.has(task.id)) next.delete(task.id);
                              else next.add(task.id);
                              return next;
                            });
                          }}
                          className="flex size-5 shrink-0 items-center justify-center rounded hover:bg-muted"
                          aria-label={t("tasks.table.toggleChildren", { title: task.title })}
                          aria-expanded={!collapsed.has(task.id)}
                        >
                          <ChevronDown className={cn("size-3.5 transition-transform", collapsed.has(task.id) && "-rotate-90")} />
                        </button>
                      ) : <span className="w-5 shrink-0" aria-hidden="true" />)}
                      <TypeIcon type={task.type} />
                      <Link
                        href={`/tasks/${task.key}`}
                        className={cn("min-w-0 truncate font-medium hover:underline", closed && "text-muted-foreground line-through decoration-1")}
                      >
                        {task.title}
                      </Link>
                      {task.subtasks && (
                        <span
                          className="inline-flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground tabular"
                          title={t("tasks.table.subtaskProgress", task.subtasks)}
                        >
                          <ListTree className="size-3" />
                          {task.subtasks.done}/{task.subtasks.total}
                          {task.subtasks.overdue > 0 && (
                            <span className="size-1.5 rounded-full bg-destructive" title={t("tasks.table.subtaskOverdue", { count: task.subtasks.overdue })} />
                          )}
                        </span>
                      )}
                    </div>
                    {task.parent && (!groupByParent || depth === 0) && (
                      <Link
                        href={`/tasks/${task.parent.key}`}
                        className="mt-0.5 inline-flex max-w-full items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                        title={task.parent.title}
                      >
                        <span>↳</span>
                        <span className="shrink-0 font-mono">{task.parent.key}</span>
                        <span className="truncate">{task.parent.title}</span>
                      </Link>
                    )}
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
