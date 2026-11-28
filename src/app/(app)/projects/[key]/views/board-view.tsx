"use client";

import { useId, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  closestCorners,
  defaultDropAnimationSideEffects,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DropAnimation,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, ChevronRight, GripVertical, ListTree, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAppData } from "@/components/app-data";
import { useNewTask } from "@/components/new-task-dialog";
import { StatusIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { ViewTask } from "@/server/services/project-views";
import { api } from "@/lib/api-client";
import { metaLabel } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { TaskCardBody } from "./task-card";

type Columns = Record<string, ViewTask[]>;
const colId = (statusId: number) => `col-${statusId}`;

const DROP_ANIMATION: DropAnimation = {
  duration: 180,
  easing: "cubic-bezier(0.16, 1, 0.3, 1)",
  sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: "0.4" } } }),
};

const subscribeReducedMotion = (onChange: () => void) => {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
};
const getReducedMotionSnapshot = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const getReducedMotionServerSnapshot = () => false;

function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, getReducedMotionServerSnapshot);
}

const BOARD_MODE_KEY = "engdeck:board:subtaskMode";
const subscribeBoardMode = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  window.addEventListener("engdeck-pref-change", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("engdeck-pref-change", onChange);
  };
};
const getBoardModeSnapshot = (): "collapsed" | "flat" => {
  try {
    return window.localStorage.getItem(BOARD_MODE_KEY) === "flat" ? "flat" : "collapsed";
  } catch {
    return "collapsed";
  }
};
const getBoardModeServerSnapshot = (): "collapsed" | "flat" => "collapsed";

function group(tasks: ViewTask[], statusIds: number[]): Columns {
  const out: Columns = Object.fromEntries(statusIds.map((id) => [colId(id), [] as ViewTask[]]));
  for (const task of tasks) (out[colId(task.status.id)] ??= []).push(task);
  return out;
}

export function BoardView({ tasks, canEdit, projectId }: { tasks: ViewTask[]; canEdit: boolean; projectId: number }) {
  const t = useTranslations();
  const { meta } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const prefersReducedMotion = usePrefersReducedMotion();
  const mode = useSyncExternalStore(subscribeBoardMode, getBoardModeSnapshot, getBoardModeServerSnapshot);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(() => new Set());
  function changeMode(next: "collapsed" | "flat") {
    try {
      window.localStorage.setItem(BOARD_MODE_KEY, next);
      window.dispatchEvent(new Event("engdeck-pref-change"));
    } catch {}
  }
  function toggleExpand(taskId: number) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }

  const { boardTasks, childrenByParent } = useMemo(() => {
    const idSet = new Set(tasks.map((task) => task.id));
    const map = new Map<number, ViewTask[]>();
    for (const task of tasks) {
      if (task.parent) {
        const list = map.get(task.parent.id) ?? [];
        list.push(task);
        map.set(task.parent.id, list);
      }
    }
    const visible = mode === "flat" ? tasks : tasks.filter((task) => !task.parent || !idSet.has(task.parent.id));
    return { boardTasks: visible, childrenByParent: map };
  }, [tasks, mode]);

  const statusIds = useMemo(() => meta.statuses.map((s) => s.id), [meta.statuses]);
  const [columns, setColumns] = useState(() => group(boardTasks, statusIds));
  const [source, setSource] = useState(() => ({ tasks, mode }));
  if (source.tasks !== tasks || source.mode !== mode) {
    setSource({ tasks, mode });
    setColumns(group(boardTasks, statusIds));
  }
  const [active, setActive] = useState<ViewTask | null>(null);
  const [origin, setOrigin] = useState<string | null>(null);
  const [closureMove, setClosureMove] = useState<{ task: ViewTask; statusId: number; orderedIds: number[]; category: string } | null>(null);
  const [closureResult, setClosureResult] = useState("");
  const [closureUrl, setClosureUrl] = useState("");
  const [closurePending, setClosurePending] = useState(false);
  const closureResultId = useId();
  const closureUrlId = useId();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const findColumn = (id: string | number) => {
    const key = String(id);
    if (key in columns) return key;
    return Object.keys(columns).find((c) => columns[c].some((task) => String(task.id) === key)) ?? null;
  };

  function onDragStart(e: DragStartEvent) {
    const col = findColumn(e.active.id);
    setOrigin(col);
    setActive(col ? (columns[col].find((x) => String(x.id) === String(e.active.id)) ?? null) : null);
  }

  function onDragOver(e: DragOverEvent) {
    const { active: a, over } = e;
    if (!over) return;
    const from = findColumn(a.id);
    const to = findColumn(over.id);
    if (!from || !to || from === to) return;
    setColumns((cols) => {
      const moving = cols[from].find((x) => String(x.id) === String(a.id));
      if (!moving) return cols;
      const target = cols[to];
      const overIndex = target.findIndex((x) => String(x.id) === String(over.id));
      const index = overIndex >= 0 ? overIndex : target.length;
      return {
        ...cols,
        [from]: cols[from].filter((x) => x.id !== moving.id),
        [to]: [...target.slice(0, index), moving, ...target.slice(index)],
      };
    });
  }

  async function onDragEnd(e: DragEndEvent) {
    const task = active;
    setActive(null);
    const { over } = e;
    const col = findColumn(e.active.id);
    if (!task || !over || !col) {
      setColumns(group(boardTasks, statusIds));
      return;
    }
    let list = columns[col];
    const oldIndex = list.findIndex((x) => x.id === task.id);
    const overIndex = list.findIndex((x) => String(x.id) === String(over.id));
    if (overIndex >= 0 && overIndex !== oldIndex) list = arrayMove(list, oldIndex, overIndex);
    const unchanged = col === origin && list.every((x, i) => x.id === columns[col][i]?.id) && overIndex === oldIndex;
    setColumns((c) => ({ ...c, [col]: list }));
    if (unchanged) return;
    const statusId = Number(col.replace("col-", ""));
    const targetStatus = meta.statuses.find((status) => status.id === statusId);
    if ((targetStatus?.category === "done" || targetStatus?.category === "cancelled") && targetStatus.category !== task.status.category) {
      setClosureMove({ task, statusId, orderedIds: list.map((x) => x.id), category: targetStatus.category });
      setClosureResult("");
      setClosureUrl("");
      return;
    }
    try {
      await api(`/tasks/${task.key}/move`, { body: { statusId, orderedIds: list.map((x) => x.id) } });
      if (statusId !== task.status.id) {
        const status = meta.statuses.find((s) => s.id === statusId);
        toast.success(t("board.moved", { key: task.key, status: metaLabel(t, "status", status) }));
      }
      router.refresh();
    } catch (err) {
      apiError.show(err);
      setColumns(group(boardTasks, statusIds));
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end gap-2">
        <div className="inline-flex rounded-lg border bg-muted/50 p-0.5">
          <button
            type="button"
            aria-pressed={mode === "collapsed"}
            onClick={() => changeMode("collapsed")}
            className={cn(
              "h-7 rounded-md px-2.5 text-xs transition-colors",
              mode === "collapsed" ? "bg-background font-medium shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t("board.subtasksCollapsed")}
          </button>
          <button
            type="button"
            aria-pressed={mode === "flat"}
            onClick={() => changeMode("flat")}
            className={cn(
              "h-7 rounded-md px-2.5 text-xs transition-colors",
              mode === "flat" ? "bg-background font-medium shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t("board.subtasksFlat")}
          </button>
        </div>
      </div>
      <DndContext
        id="project-board"
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setActive(null);
          setColumns(group(boardTasks, statusIds));
        }}
      >
        <div
          tabIndex={0}
          role="region"
          aria-label="Board"
          className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 focus-visible:outline-2 focus-visible:outline-ring sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
        >
          {meta.statuses.map((status) => (
            <Column
              key={status.id}
              id={colId(status.id)}
              status={status}
              tasks={columns[colId(status.id)] ?? []}
              canEdit={canEdit}
              projectId={projectId}
              mode={mode}
              childrenByParent={childrenByParent}
              expandedIds={expandedIds}
              onToggleExpand={toggleExpand}
            />
          ))}
        </div>
        <DragOverlay dropAnimation={prefersReducedMotion ? null : DROP_ANIMATION}>
          {active && (
            <div className="vx-drag-overlay w-72 cursor-grabbing rounded-lg border border-primary/30 bg-card p-3 shadow-xl">
              <TaskCardBody task={active} />
            </div>
          )}
        </DragOverlay>
      </DndContext>
      <p className="text-xs text-muted-foreground">{t("board.closedHint")}</p>
      <Dialog open={closureMove !== null} onOpenChange={(open) => {
        if (!open && !closurePending) {
          setClosureMove(null);
          setColumns(group(boardTasks, statusIds));
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(`tasks.closures.${closureMove?.category === "cancelled" ? "cancelTitle" : "doneTitle"}`)}</DialogTitle>
            <DialogDescription>{t("tasks.closures.description")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor={closureResultId}>{t("tasks.closures.result")}</Label>
              <Textarea id={closureResultId} value={closureResult} onChange={(e) => setClosureResult(e.target.value)} rows={4} autoFocus />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={closureUrlId}>{t("tasks.closures.urlEvidence")}</Label>
              <input id={closureUrlId} type="url" className="h-9 rounded-md border bg-transparent px-3 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none" value={closureUrl} onChange={(e) => setClosureUrl(e.target.value)} placeholder="https://" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={closurePending} onClick={() => { setClosureMove(null); setColumns(group(boardTasks, statusIds)); }}>{t("common.cancel")}</Button>
            <Button disabled={closurePending || !closureResult.trim()} onClick={async () => {
              if (!closureMove) return;
              setClosurePending(true);
              try {
                const evidence = closureUrl.trim() ? [{ kind: "url", url: closureUrl.trim(), label: closureUrl.trim() }] : [];
                await api(`/tasks/${closureMove.task.key}/move`, { body: { statusId: closureMove.statusId, orderedIds: closureMove.orderedIds, closure: { result: closureResult.trim(), evidence } } });
                toast.success(t("board.moved", { key: closureMove.task.key, status: metaLabel(t, "status", meta.statuses.find((s) => s.id === closureMove.statusId)) }));
                setClosureMove(null);
                router.refresh();
              } catch (err) {
                apiError.show(err);
                setColumns(group(boardTasks, statusIds));
                setClosureMove(null);
              } finally { setClosurePending(false); }
            }}>{closurePending && <Loader2 className="animate-spin" />}{t("tasks.closures.submit")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Column({
  id,
  status,
  tasks,
  canEdit,
  projectId,
  mode,
  childrenByParent,
  expandedIds,
  onToggleExpand,
}: {
  id: string;
  status: { id: number; key: string; name: string; color: string; category: string; isSystem: boolean };
  tasks: ViewTask[];
  canEdit: boolean;
  projectId: number;
  mode: "collapsed" | "flat";
  childrenByParent: Map<number, ViewTask[]>;
  expandedIds: Set<number>;
  onToggleExpand: (taskId: number) => void;
}) {
  const t = useTranslations();
  const openNewTask = useNewTask();
  const { setNodeRef, isOver } = useDroppable({ id, disabled: !canEdit });
  return (
    <section
      className={cn(
        "relative flex w-72 shrink-0 snap-start flex-col rounded-xl border border-border/80 bg-muted/30 transition-colors duration-[var(--vx-duration-feedback)]",
        isOver && "border-course/40",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "vx-ribbon pointer-events-none absolute inset-y-3 start-0 w-0.5 rounded-full transition-opacity duration-[var(--vx-duration-feedback)]",
          isOver ? "opacity-100" : "opacity-0",
        )}
      />
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <StatusIcon status={status} />
        <h3 className="truncate text-sm font-medium">{metaLabel(t, "status", status)}</h3>
        <span className="specimen-plate text-muted-foreground tabular">{tasks.length}</span>
        <span
          className="ms-auto size-2.5 rounded-[3px] ring-1 ring-black/10 dark:ring-white/15"
          style={{ backgroundColor: status.color }}
          aria-hidden
        />
      </header>
      <SortableContext id={id} items={tasks.map((x) => String(x.id))} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className={cn("flex min-h-24 flex-1 flex-col gap-2 rounded-b-xl px-2 pb-2 transition-colors", isOver && "bg-course/5")}
        >
          {tasks.map((task) => (
            <Card
              key={task.id}
              task={task}
              canEdit={canEdit}
              childrenList={mode === "collapsed" ? childrenByParent.get(task.id) : undefined}
              expanded={expandedIds.has(task.id)}
              onToggleExpand={() => onToggleExpand(task.id)}
            />
          ))}
          {tasks.length === 0 && (
            <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed py-6 text-xs text-muted-foreground/70">
              {t("board.emptyColumn")}
            </div>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => openNewTask({ projectId, statusId: status.id })}
              className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
            >
              <Plus className="size-3.5" />
              {t("board.addTask")}
            </button>
          )}
        </div>
      </SortableContext>
    </section>
  );
}

function Card({
  task,
  canEdit,
  childrenList,
  expanded,
  onToggleExpand,
}: {
  task: ViewTask;
  canEdit: boolean;
  childrenList?: ViewTask[];
  expanded?: boolean;
  onToggleExpand?: () => void;
}) {
  const t = useTranslations();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: String(task.id), disabled: !canEdit });
  const hasVisibleChildren = !!childrenList && childrenList.length > 0;
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "vx-card-lift rounded-lg border border-border/80 bg-card p-3 shadow-xs hover:border-primary/35",
        isDragging && "vx-card-lift-dragging opacity-40",
        task.openBlockers > 0 && "ring-1 ring-destructive/35",
      )}
    >
      <div className="flex items-start gap-1">
        {canEdit && (
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={task.key}
            className="-ms-1 mt-0.5 inline-flex size-6 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded text-muted-foreground/70 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing"
          >
            <GripVertical className="size-3.5" aria-hidden="true" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <Link
            href={`/tasks/${task.key}`}
            draggable={false}
            className="block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <TaskCardBody task={task} hideSubtasks={hasVisibleChildren} />
            {task.latestProgress && <p className="mt-2 line-clamp-2 border-t pt-2 text-xs text-muted-foreground">{task.latestProgress.summary}</p>}
          </Link>
          {hasVisibleChildren && (
            <button
              type="button"
              aria-expanded={!!expanded}
              aria-label={expanded ? t("board.collapseSubtasks") : t("board.expandSubtasks", { count: task.subtasks?.total ?? childrenList.length })}
              onClick={onToggleExpand}
              className={cn(
                "mt-2 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground tabular hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                (task.subtasks?.overdue ?? 0) > 0 && "text-destructive",
              )}
            >
              {expanded ? <ChevronDown className="size-3" aria-hidden="true" /> : <ChevronRight className="size-3" aria-hidden="true" />}
              <ListTree className="size-3.5" aria-hidden="true" />
              <span>{task.subtasks ? `${task.subtasks.done}/${task.subtasks.total}` : childrenList.length}</span>
            </button>
          )}
        </div>
      </div>
      {expanded && hasVisibleChildren && (
        <div className="mt-2 space-y-1 border-t ps-2 pt-2">
          {childrenList.map((child) => {
            const childClosed = child.status.category === "done" || child.status.category === "cancelled";
            return (
              <Link
                key={child.id}
                href={`/tasks/${child.key}`}
                draggable={false}
                className="flex items-center gap-1.5 rounded px-1.5 py-1 text-xs hover:bg-muted/70"
              >
                <StatusIcon status={child.status} className="size-3 shrink-0" />
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{child.key}</span>
                <span className={cn("min-w-0 flex-1 truncate", childClosed && "text-muted-foreground line-through")}>
                  {child.title}
                </span>
                <UserAvatar user={child.assignee} size="xs" />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
