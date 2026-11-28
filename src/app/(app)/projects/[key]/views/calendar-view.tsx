"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import {
  defaultDropAnimationSideEffects,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  type DropAnimation,
} from "@dnd-kit/core";
import { ChevronLeft, ChevronRight, Diamond, GripVertical, Info } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { StatusIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { ProjectTaskView, ViewTask } from "@/server/services/project-views";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { isClosed } from "./task-card";
import { fromDay, toDay } from "./timeline-view";

const DAY = 86_400_000;
const MAX = 3;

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

export function CalendarView({ data, canEdit }: { data: ProjectTaskView; canEdit: boolean }) {
  const t = useTranslations();
  const tc = useTranslations("calendar");
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const apiError = useApiError();
  const prefersReducedMotion = usePrefersReducedMotion();
  const weekStart = locale === "en" ? 0 : 1;
  const [month, setMonth] = useState(() => data.today.slice(0, 7));
  const [activeTask, setActiveTask] = useState<ViewTask | null>(null);
  const [overrides, setOverrides] = useState<Record<number, { startDate: string | null; dueDate: string | null }>>({});
  const [source, setSource] = useState(data.tasks);
  if (source !== data.tasks) {
    setSource(data.tasks);
    setOverrides({});
  }
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const showSubtasks = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("storage", onChange);
      window.addEventListener("engdeck-pref-change", onChange);
      return () => {
        window.removeEventListener("storage", onChange);
        window.removeEventListener("engdeck-pref-change", onChange);
      };
    },
    () => {
      try {
        return window.localStorage.getItem("engdeck:calendar:showSubtasks") !== "0";
      } catch {
        return true;
      }
    },
    () => true,
  );
  function toggleShowSubtasks() {
    try {
      window.localStorage.setItem("engdeck:calendar:showSubtasks", showSubtasks ? "0" : "1");
      window.dispatchEvent(new Event("engdeck-pref-change"));
    } catch {}
  }

  const tasks = useMemo(() => data.tasks.map((task) => ({ ...task, ...overrides[task.id] })), [data.tasks, overrides]);
  const visibleTasks = useMemo(
    () => (showSubtasks ? tasks : tasks.filter((task) => !task.parent)),
    [tasks, showSubtasks],
  );
  const byDay = useMemo(() => {
    const map = new Map<string, ViewTask[]>();
    for (const task of visibleTasks) if (task.dueDate) map.set(task.dueDate, [...(map.get(task.dueDate) ?? []), task]);
    for (const list of map.values()) list.sort((a, b) => Number(isClosed(a)) - Number(isClosed(b)) || (b.priority?.level ?? 0) - (a.priority?.level ?? 0));
    return map;
  }, [visibleTasks]);
  const milestonesByDay = useMemo(() => {
    const map = new Map<string, typeof data.milestones>();
    for (const m of data.milestones) if (m.dueDate) map.set(m.dueDate, [...(map.get(m.dueDate) ?? []), m]);
    return map;
  }, [data]);

  const [y, m] = month.split("-").map(Number);
  const first = Date.UTC(y, m - 1, 1) / DAY;
  const offset = (new Date(first * DAY).getUTCDay() - weekStart + 7) % 7;
  const gridStart = first - offset;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const weeks = Math.ceil((offset + daysInMonth) / 7);
  const cells = Array.from({ length: weeks * 7 }, (_, i) => gridStart + i);
  const today = data.today;
  const unscheduled = visibleTasks.filter((task) => !task.dueDate).length;

  const shift = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  };

  function onDragStart(e: DragStartEvent) {
    setActiveTask(tasks.find((x) => String(x.id) === String(e.active.id)) ?? null);
  }

  async function onDragEnd(e: DragEndEvent) {
    setActiveTask(null);
    if (!e.over) return;
    const task = tasks.find((x) => String(x.id) === String(e.active.id));
    const target = String(e.over.id);
    if (!task || !task.dueDate || task.dueDate === target) return;
    const delta = toDay(target) - toDay(task.dueDate);
    const body: Record<string, string> = { dueDate: target };
    if (task.startDate) body.startDate = fromDay(toDay(task.startDate) + delta);
    setOverrides((o) => ({ ...o, [task.id]: { startDate: body.startDate ?? task.startDate, dueDate: target } }));
    try {
      await api(`/tasks/${task.key}`, { method: "PATCH", body });
      toast.success(t("views.rescheduled", { key: task.key }));
      router.refresh();
    } catch (err) {
      apiError.show(err);
      setOverrides((o) => {
        const copy = { ...o };
        delete copy[task.id];
        return copy;
      });
    }
  }

  const weekdays = Array.from({ length: 7 }, (_, i) => format.dateTime(new Date((gridStart + i) * DAY), { weekday: "short", timeZone: "UTC" }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" onClick={() => shift(-1)} aria-label={tc("previous")}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon-sm" onClick={() => shift(1)} aria-label={tc("next")}>
            <ChevronRight />
          </Button>
        </div>
        <h3 className="min-w-32 text-base font-semibold tracking-tight tabular">
          {format.dateTime(new Date(first * DAY), { year: "numeric", month: "long", timeZone: "UTC" })}
        </h3>
        <Button variant="ghost" size="sm" className="h-8" onClick={() => setMonth(today.slice(0, 7))}>
          {tc("today")}
        </Button>
        <Button
          variant={showSubtasks ? "secondary" : "outline"}
          size="sm"
          className="h-8"
          aria-pressed={showSubtasks}
          onClick={toggleShowSubtasks}
        >
          {tc("showSubtasks")}
        </Button>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground sm:ms-auto">
          <Info className="size-3.5" />
          {tc("hint")}
          {unscheduled > 0 && <span>· {t("views.unscheduled", { count: unscheduled })}</span>}
        </p>
      </div>

      <DndContext id="project-calendar" sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveTask(null)}>
        <div tabIndex={0} role="region" aria-label={format.dateTime(new Date(first * DAY), { year: "numeric", month: "long", timeZone: "UTC" })} className="overflow-x-auto rounded-xl border bg-card focus-visible:outline-2 focus-visible:outline-ring">
          <div role="grid" aria-label={format.dateTime(new Date(first * DAY), { year: "numeric", month: "long", timeZone: "UTC" })} className="min-w-[44rem]">
            <div role="row" className="grid grid-cols-7">
              {weekdays.map((w, i) => (
                <div key={i} role="columnheader" className="border-b px-2 py-2 text-xs font-medium text-muted-foreground">
                  {w}
                </div>
              ))}
            </div>
            {Array.from({ length: weeks }, (_, w) => (
              <div key={w} role="row" className="grid grid-cols-7">
                {cells.slice(w * 7, w * 7 + 7).map((d, i) => {
                  const date = fromDay(d);
                  return (
                    <DayCell
                      key={date}
                      date={date}
                      inMonth={date.slice(0, 7) === month}
                      isToday={date === today}
                      lastCol={i === 6}
                      tasks={byDay.get(date) ?? []}
                      milestones={milestonesByDay.get(date) ?? []}
                      canEdit={canEdit}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <DragOverlay dropAnimation={prefersReducedMotion ? null : DROP_ANIMATION}>
          {activeTask && (
            <div
              className={cn(
                "vx-drag-overlay flex w-44 items-center gap-1.5 rounded-md border bg-background px-1.5 py-1 text-[11px] shadow-lg",
                activeTask.isOverdue && "border-destructive/40",
              )}
              style={{ borderInlineStart: `3px solid ${activeTask.status.color}` }}
            >
              <ChipContent task={activeTask} />
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

function DayCell({
  date,
  inMonth,
  isToday,
  lastCol,
  tasks,
  milestones,
  canEdit,
}: {
  date: string;
  inMonth: boolean;
  isToday: boolean;
  lastCol: boolean;
  tasks: ViewTask[];
  milestones: ProjectTaskView["milestones"];
  canEdit: boolean;
}) {
  const tc = useTranslations("calendar");
  const { setNodeRef, isOver } = useDroppable({ id: date, disabled: !canEdit });
  const day = Number(date.slice(8));
  return (
    <div
      ref={setNodeRef}
      role="gridcell"
      aria-label={date}
      className={cn(
        "min-h-28 border-b p-1.5 transition-colors duration-[var(--vx-duration-feedback)]",
        !lastCol && "border-e",
        !inMonth && "bg-muted/30",
        isOver && "bg-primary/10 ring-1 ring-primary/40 ring-inset",
      )}
    >
      <div className="mb-1 flex items-center justify-between px-1">
        <span
          className={cn(
            "inline-flex size-6 items-center justify-center rounded-full text-xs tabular",
            !inMonth && "text-muted-foreground/60",
            isToday && "bg-primary font-semibold text-primary-foreground",
          )}
        >
          {day}
        </span>
      </div>
      <div className="space-y-1">
        {milestones.map((m) => (
          <div key={m.id} className="flex items-center gap-1 truncate rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary" title={tc("milestoneDue")}>
            <Diamond className="size-3 shrink-0 fill-primary/30" />
            <span className="truncate">{m.name}</span>
          </div>
        ))}
        {tasks.slice(0, MAX).map((task) => (
          <Chip key={task.id} task={task} canEdit={canEdit} />
        ))}
        {tasks.length > MAX && (
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className="min-h-6 w-full rounded px-1.5 text-start text-[11px] text-muted-foreground hover:bg-muted">
                {tc("more", { count: tasks.length - MAX })}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-72 space-y-1 overscroll-contain p-2" align="start">
              {tasks.map((task) => (
                <Chip key={task.id} task={task} canEdit={false} />
              ))}
            </PopoverContent>
          </Popover>
        )}
      </div>
    </div>
  );
}

function ChipContent({ task }: { task: ViewTask }) {
  const closed = isClosed(task);
  return (
    <>
      <StatusIcon status={task.status} className="size-3" />
      {task.parent && <span className="shrink-0 text-muted-foreground" aria-hidden="true">↳</span>}
      <span className={cn("min-w-0 flex-1 truncate", closed && "text-muted-foreground line-through")}>{task.title}</span>
      <UserAvatar user={task.assignee} size="xs" className="size-4 text-[7px]" />
    </>
  );
}

function Chip({ task, canEdit }: { task: ViewTask; canEdit: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: String(task.id), disabled: !canEdit });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex items-center gap-0.5 rounded-md border bg-background pe-1 text-[11px] transition-colors duration-[var(--vx-duration-feedback)] hover:border-primary/40",
        task.isOverdue && "border-destructive/40",
        isDragging && "opacity-40",
      )}
      style={{ borderInlineStart: `3px solid ${task.status.color}` }}
    >
      {canEdit && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={task.key}
          className="inline-flex size-6 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-s text-muted-foreground/70 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing"
        >
          <GripVertical className="size-3" aria-hidden="true" />
        </button>
      )}
      <Link
        href={`/tasks/${task.key}`}
        draggable={false}
        title={task.parent ? `${task.parent.key} › ${task.key} ${task.title}` : `${task.key} ${task.title}`}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-1.5 rounded-sm py-0.5 focus-visible:outline-2 focus-visible:outline-ring",
          !canEdit && "ps-1.5",
        )}
      >
        <ChipContent task={task} />
      </Link>
    </div>
  );
}
