"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { DndContext, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { ChevronLeft, ChevronRight, Diamond, Info } from "lucide-react";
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

export function CalendarView({ data, canEdit }: { data: ProjectTaskView; canEdit: boolean }) {
  const t = useTranslations();
  const tc = useTranslations("calendar");
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const apiError = useApiError();
  const weekStart = locale === "en" ? 0 : 1;
  const [month, setMonth] = useState(() => data.today.slice(0, 7));
  const [overrides, setOverrides] = useState<Record<number, { startDate: string | null; dueDate: string | null }>>({});
  const [source, setSource] = useState(data.tasks);
  if (source !== data.tasks) {
    setSource(data.tasks);
    setOverrides({});
  }
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }));

  const tasks = useMemo(() => data.tasks.map((task) => ({ ...task, ...overrides[task.id] })), [data.tasks, overrides]);
  const byDay = useMemo(() => {
    const map = new Map<string, ViewTask[]>();
    for (const task of tasks) if (task.dueDate) map.set(task.dueDate, [...(map.get(task.dueDate) ?? []), task]);
    for (const list of map.values()) list.sort((a, b) => Number(isClosed(a)) - Number(isClosed(b)) || (b.priority?.level ?? 0) - (a.priority?.level ?? 0));
    return map;
  }, [tasks]);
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
  const unscheduled = tasks.filter((task) => !task.dueDate).length;

  const shift = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  };

  async function onDragEnd(e: DragEndEvent) {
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
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground sm:ml-auto">
          <Info className="size-3.5" />
          {tc("hint")}
          {unscheduled > 0 && <span>· {t("views.unscheduled", { count: unscheduled })}</span>}
        </p>
      </div>

      <DndContext id="project-calendar" sensors={sensors} onDragEnd={onDragEnd}>
        <div className="overflow-x-auto rounded-xl border bg-card">
          <div className="grid min-w-[44rem] grid-cols-7">
            {weekdays.map((w, i) => (
              <div key={i} className="border-b px-2 py-2 text-xs font-medium text-muted-foreground">
                {w}
              </div>
            ))}
            {cells.map((d, i) => {
              const date = fromDay(d);
              return (
                <DayCell
                  key={date}
                  date={date}
                  inMonth={date.slice(0, 7) === month}
                  isToday={date === today}
                  lastCol={i % 7 === 6}
                  tasks={byDay.get(date) ?? []}
                  milestones={milestonesByDay.get(date) ?? []}
                  canEdit={canEdit}
                />
              );
            })}
          </div>
        </div>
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
      className={cn(
        "min-h-28 border-b p-1.5 transition-colors",
        !lastCol && "border-r",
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
              <button type="button" className="w-full rounded px-1.5 text-left text-[11px] text-muted-foreground hover:bg-muted">
                {tc("more", { count: tasks.length - MAX })}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-72 space-y-1 p-2" align="start">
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

function Chip({ task, canEdit }: { task: ViewTask; canEdit: boolean }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: String(task.id), disabled: !canEdit });
  const closed = isClosed(task);
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={cn("relative touch-manipulation", isDragging && "z-50 opacity-90 shadow-lg")}
    >
      <Link
        href={`/tasks/${task.key}`}
        draggable={false}
        title={`${task.key} ${task.title}`}
        className={cn(
          "flex items-center gap-1.5 rounded-md border bg-background px-1.5 py-0.5 text-[11px] hover:border-primary/40",
          canEdit && "cursor-grab",
          task.isOverdue && "border-destructive/40",
        )}
        style={{ borderLeft: `3px solid ${task.status.color}` }}
      >
        <StatusIcon status={task.status} className="size-3" />
        <span className={cn("min-w-0 flex-1 truncate", closed && "text-muted-foreground line-through")}>{task.title}</span>
        <UserAvatar user={task.assignee} size="xs" className="size-4 text-[7px]" />
      </Link>
    </div>
  );
}
