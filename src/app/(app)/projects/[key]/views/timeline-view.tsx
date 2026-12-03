"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { AlertTriangle, CornerDownRight, Diamond, Info } from "lucide-react";
import type { DependencyRiskReasonCode } from "@/server/services/tasks";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { StatusIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { MilestoneDTO } from "@/server/services/milestones";
import type { ProjectTaskView, ViewTask } from "@/server/services/project-views";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { isClosed } from "./task-card";

const DAY = 86_400_000;
const LEFT = 272;
const ROW = 36;
const GROUP = 32;
const ZOOM = { day: 34, week: 14, month: 5 } as const;
type Zoom = keyof typeof ZOOM;

export const toDay = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
};
export const fromDay = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

type Span = { start: number; end: number };
function spanOf(task: { startDate: string | null; dueDate: string | null }): Span | null {
  const s = task.startDate ? toDay(task.startDate) : null;
  const e = task.dueDate ? toDay(task.dueDate) : null;
  if (s == null && e == null) return null;
  return { start: s ?? e!, end: e ?? s! };
}

type Drag = { id: number; mode: "move" | "start" | "end"; x: number; delta: number; moved: boolean };
type Row = { kind: "group"; milestone: MilestoneDTO | null; count: number } | { kind: "task"; task: ViewTask; span: Span; depth: number; rollup?: Span | null };

export function TimelineView({ data, canEdit }: { data: ProjectTaskView; canEdit: boolean }) {
  const t = useTranslations();
  const tl = useTranslations("timeline");
  const format = useFormatter();
  const router = useRouter();
  const apiError = useApiError();
  const [zoom, setZoom] = useState<Zoom>("day");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [overrides, setOverrides] = useState<Record<number, { startDate: string | null; dueDate: string | null }>>({});
  const [source, setSource] = useState(data.tasks);
  if (source !== data.tasks) {
    setSource(data.tasks);
    setOverrides({});
  }
  const scroller = useRef<HTMLDivElement>(null);
  const px = ZOOM[zoom];
  const today = toDay(data.today);

  const tasks = useMemo(() => data.tasks.map((task) => ({ ...task, ...overrides[task.id] })), [data.tasks, overrides]);
  const scheduled = tasks.filter((task) => spanOf(task));
  const unscheduled = tasks.filter((task) => !spanOf(task));

  const rows = useMemo(() => {
    const out: Row[] = [];
    const groups: (MilestoneDTO | null)[] = [...data.milestones, null];
    for (const m of groups) {
      const list = scheduled
        .filter((task) => (m ? task.milestone?.id === m.id : !task.milestone || !data.milestones.some((x) => x.id === task.milestone!.id)))
        .map((task) => ({ task, span: spanOf(task)! }));
      if (!list.length && !(m && m.dueDate)) continue;
      out.push({ kind: "group", milestone: m, count: list.length });
      const byId = new Map(list.map((entry) => [entry.task.id, entry]));
      const children = new Map<number, typeof list>();
      const roots: typeof list = [];
      for (const entry of list) {
        const pid = entry.task.parent?.id;
        if (pid && byId.has(pid)) {
          const arr = children.get(pid) ?? [];
          arr.push(entry);
          children.set(pid, arr);
        } else {
          roots.push(entry);
        }
      }
      const bySpan = (a: (typeof list)[number], b: (typeof list)[number]) =>
        a.span.start - b.span.start || a.span.end - b.span.end || a.task.id - b.task.id;
      roots.sort(bySpan);
      for (const arr of children.values()) arr.sort(bySpan);
      const rollupSpan = (entry: (typeof list)[number], seen = new Set<number>()): Span => {
        if (seen.has(entry.task.id)) return entry.span;
        seen.add(entry.task.id);
        let start = entry.span.start;
        let end = entry.span.end;
        for (const child of children.get(entry.task.id) ?? []) {
          const cs = rollupSpan(child, seen);
          if (cs.start < start) start = cs.start;
          if (cs.end > end) end = cs.end;
        }
        return { start, end };
      };
      const visited = new Set<number>();
      const walk = (entry: (typeof list)[number], depth: number) => {
        if (visited.has(entry.task.id)) return;
        visited.add(entry.task.id);
        const agg = rollupSpan(entry);
        const rollup = agg.start < entry.span.start || agg.end > entry.span.end ? agg : null;
        out.push({ kind: "task", task: entry.task, span: entry.span, depth: Math.min(depth, 2), rollup });
        for (const child of children.get(entry.task.id) ?? []) walk(child, depth + 1);
      };
      for (const r of roots) walk(r, 0);
      for (const entry of list) if (!visited.has(entry.task.id)) walk(entry, 0);
    }
    return out;
  }, [scheduled, data.milestones]);

  const range = useMemo(() => {
    const points = [today];
    scheduled.forEach((task) => {
      const s = spanOf(task)!;
      points.push(s.start, s.end);
    });
    data.milestones.forEach((m) => {
      if (m.dueDate) points.push(toDay(m.dueDate));
      if (m.startDate) points.push(toDay(m.startDate));
    });
    const pad = zoom === "day" ? 5 : zoom === "week" ? 14 : 30;
    let start = Math.min(...points) - pad;
    const end = Math.max(...points) + pad * 2;
    const dow = new Date(start * DAY).getUTCDay();
    start -= (dow + 6) % 7;
    return { start, days: end - start + 1 };
  }, [scheduled, data.milestones, today, zoom]);

  const width = range.days * px;
  const x = (day: number) => (day - range.start) * px;

  const yById = new Map<number, number>();
  let y = 0;
  for (const r of rows) {
    if (r.kind === "task") yById.set(r.task.id, y + ROW / 2);
    y += r.kind === "group" ? GROUP : ROW;
  }
  const bodyHeight = y;

  const months = useMemo(() => {
    const out: { start: number; days: number; label: string }[] = [];
    let d = range.start;
    while (d < range.start + range.days) {
      const date = new Date(d * DAY);
      const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) / DAY;
      const end = Math.min(next, range.start + range.days);
      out.push({ start: d, days: end - d, label: format.dateTime(date, { year: "numeric", month: "short", timeZone: "UTC" }) });
      d = end;
    }
    return out;
  }, [range, format]);

  function applyDelta(span: Span, mode: Drag["mode"], delta: number): Span {
    if (mode === "move") return { start: span.start + delta, end: span.end + delta };
    if (mode === "start") return { start: Math.min(span.start + delta, span.end), end: span.end };
    return { start: span.start, end: Math.max(span.end + delta, span.start) };
  }

  function effective(task: ViewTask, span: Span): Span {
    return drag && drag.id === task.id ? applyDelta(span, drag.mode, drag.delta) : span;
  }

  async function commitDelta(task: ViewTask, mode: Drag["mode"], delta: number) {
    const span = spanOf(task)!;
    const next = applyDelta(span, mode, delta);
    const body: Record<string, string> = {};
    if (mode === "move") {
      if (task.startDate) body.startDate = fromDay(next.start);
      if (task.dueDate) body.dueDate = fromDay(next.end);
    } else if (mode === "start") body.startDate = fromDay(next.start);
    else body.dueDate = fromDay(next.end);
    const patch = { startDate: body.startDate ?? task.startDate, dueDate: body.dueDate ?? task.dueDate };
    if (patch.startDate === task.startDate && patch.dueDate === task.dueDate) return;
    setOverrides((o) => ({ ...o, [task.id]: patch }));
    setAnnouncement(`${t("views.rescheduled", { key: task.key })} ${patch.startDate ?? ""} ${patch.dueDate ?? ""}`.trim());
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

  function startDrag(e: React.PointerEvent, task: ViewTask, mode: Drag["mode"]) {
    if (!canEdit || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ id: task.id, mode, x: e.clientX, delta: 0, moved: false });
  }
  function moveDrag(e: React.PointerEvent) {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const delta = Math.round(dx / px);
    if (delta !== drag.delta || (!drag.moved && Math.abs(dx) > 3)) setDrag({ ...drag, delta, moved: drag.moved || Math.abs(dx) > 3 });
  }
  function endDrag(e: React.PointerEvent, task: ViewTask) {
    if ((e.currentTarget as HTMLElement).hasPointerCapture?.(e.pointerId)) {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    }
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (!d.moved) {
      if (d.mode === "move") router.push(`/tasks/${task.key}`);
      return;
    }
    if (d.delta !== 0) void commitDelta(task, d.mode, d.delta);
  }

  function scrollToToday() {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroller.current?.scrollTo({ left: Math.max(0, x(today) - 200), behavior: reduced ? "auto" : "smooth" });
  }

  const todayOffset = Math.max(0, (today - range.start) * px - 200);
  useEffect(() => {
    scroller.current?.scrollTo({ left: todayOffset });
  }, [zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!tasks.length) return <EmptyState description={t("views.noTasks")} />;

  const arrows = data.dependencies
    .map((dep) => {
      const from = rows.find((r) => r.kind === "task" && r.task.id === dep.dependsOnId) as Extract<Row, { kind: "task" }> | undefined;
      const to = rows.find((r) => r.kind === "task" && r.task.id === dep.taskId) as Extract<Row, { kind: "task" }> | undefined;
      if (!from || !to) return null;
      const a = effective(from.task, from.span);
      const b = effective(to.task, to.span);
      const x1 = x(a.end + 1);
      const y1 = yById.get(from.task.id)!;
      const x2 = x(b.start);
      const y2 = yById.get(to.task.id)!;
      const mid = x1 + 8;
      return { key: `${dep.taskId}-${dep.dependsOnId}`, d: `M${x1},${y1} H${mid} V${y2} H${x2 - 2}`, late: b.start <= a.end };
    })
    .filter((v): v is NonNullable<typeof v> => !!v);

  return (
    <div className="space-y-3">
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-muted/50 p-0.5">
          {(Object.keys(ZOOM) as Zoom[]).map((z) => (
            <button
              key={z}
              type="button"
              aria-pressed={zoom === z}
              onClick={() => setZoom(z)}
              className={cn("h-7 rounded-md px-2.5 text-sm", zoom === z ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {tl(z)}
            </button>
          ))}
        </div>
        <Button variant="outline" size="sm" className="h-8" onClick={scrollToToday}>
          {tl("today")}
        </Button>
        {canEdit && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Info className="size-3.5" />
            {tl("hint")}
          </p>
        )}
      </div>

      <div ref={scroller} tabIndex={0} role="region" aria-label="Timeline" className="relative max-h-[70vh] overflow-auto rounded-xl border bg-card focus-visible:outline-2 focus-visible:outline-ring">
        <div style={{ width: LEFT + width }} className="relative">
          <div className="sticky top-0 z-20 flex border-b bg-card">
            <div className="sticky left-0 z-30 flex shrink-0 items-end border-r bg-card px-3 pb-1.5 text-xs font-medium text-muted-foreground" style={{ width: LEFT }}>
              {tl("task")}
            </div>
            <div className="relative h-12" style={{ width }}>
              {months.map((m) => (
                <div key={m.start} className="absolute top-0 h-6 truncate border-l px-2 pt-1 text-xs font-medium" style={{ left: x(m.start), width: m.days * px }}>
                  {m.label}
                </div>
              ))}
              <DayScale start={range.start} days={range.days} px={px} zoom={zoom} today={today} />
            </div>
          </div>

          <div className="relative" style={{ height: bodyHeight }}>
            <div className="pointer-events-none absolute inset-y-0" style={{ left: LEFT, width }}>
              {zoom === "day" &&
                Array.from({ length: range.days }, (_, i) => range.start + i)
                  .filter((d) => [0, 6].includes(new Date(d * DAY).getUTCDay()))
                  .map((d) => <div key={d} className="absolute inset-y-0 bg-muted/50" style={{ left: x(d), width: px }} />)}
              <div className="absolute inset-y-0 z-10 w-px bg-primary" style={{ left: x(today) + px / 2 }} />
              <svg className="absolute inset-0 z-[5] overflow-visible" width={width} height={bodyHeight}>
                <defs>
                  <marker id="tl-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M0,0 L8,4 L0,8 z" className="fill-muted-foreground" />
                  </marker>
                  <marker id="tl-arrow-late" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M0,0 L8,4 L0,8 z" className="fill-destructive" />
                  </marker>
                </defs>
                {arrows.map((a) => (
                  <path
                    key={a.key}
                    d={a.d}
                    fill="none"
                    strokeWidth={1.25}
                    className={a.late ? "stroke-destructive" : "stroke-muted-foreground/70"}
                    markerEnd={`url(#${a.late ? "tl-arrow-late" : "tl-arrow"})`}
                  />
                ))}
              </svg>
            </div>

            {rows.map((r) =>
              r.kind === "group" ? (
                <div key={`g-${r.milestone?.id ?? "none"}`} className="flex border-b bg-muted/30" style={{ height: GROUP }}>
                  <div className="sticky left-0 z-[15] flex shrink-0 items-center gap-2 border-r bg-[color-mix(in_oklab,var(--muted)_30%,var(--card))] px-3 text-xs font-medium" style={{ width: LEFT }}>
                    <Diamond className={cn("size-3.5", r.milestone ? "fill-primary/20 text-primary" : "text-muted-foreground")} />
                    <span className="truncate">{r.milestone ? r.milestone.name : t("views.noMilestone")}</span>
                    <span className="text-muted-foreground tabular">{r.count}</span>
                  </div>
                  <div className="relative" style={{ width }}>
                    {r.milestone?.startDate && r.milestone.dueDate && (
                      <div
                        className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-primary/15"
                        style={{ left: x(toDay(r.milestone.startDate)), width: (toDay(r.milestone.dueDate) - toDay(r.milestone.startDate) + 1) * px }}
                      />
                    )}
                    {r.milestone?.dueDate && (
                      <div
                        className="absolute top-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1"
                        style={{ left: x(toDay(r.milestone.dueDate)) + px / 2 }}
                        title={`${tl("milestone")}: ${r.milestone.name}`}
                      >
                        <span className={cn("size-3 rotate-45 rounded-[2px] border-2", r.milestone.status === "closed" ? "border-success bg-success" : r.milestone.isOverdue ? "border-destructive bg-destructive/30" : "border-primary bg-card")} />
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <TaskRow
                  key={r.task.id}
                  task={r.task}
                  span={effective(r.task, r.span)}
                  depth={r.depth}
                  rollup={r.rollup ?? null}
                  x={x}
                  px={px}
                  width={width}
                  canEdit={canEdit}
                  dragging={drag?.id === r.task.id}
                  onPointerDown={startDrag}
                  onPointerMove={moveDrag}
                  onPointerUp={(e) => endDrag(e, r.task)}
                  onActivate={() => router.push(`/tasks/${r.task.key}`)}
                  onKeyboardAdjust={(mode, delta) => void commitDelta(r.task, mode, delta)}
                />
              ),
            )}
          </div>
        </div>
      </div>

      {unscheduled.length > 0 && (
        <details className="rounded-xl border bg-card">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
            {t("views.unscheduledTitle")} <span className="text-muted-foreground">· {t("views.unscheduled", { count: unscheduled.length })}</span>
          </summary>
          <ul className="divide-y border-t">
            {unscheduled.map((task) => (
              <li key={task.id}>
                <Link href={`/tasks/${task.key}`} className="flex items-center gap-3 px-4 py-2 text-sm hover:bg-muted/60">
                  <StatusIcon status={task.status} />
                  <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">{task.key}</span>
                  <span className="min-w-0 flex-1 truncate">{task.title}</span>
                  <UserAvatar user={task.assignee} size="xs" />
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function DayScale({ start, days, px, zoom, today }: { start: number; days: number; px: number; zoom: Zoom; today: number }) {
  const format = useFormatter();
  const items = Array.from({ length: days }, (_, i) => start + i);
  if (zoom === "month") return null;
  const shown = zoom === "day" ? items : items.filter((d) => new Date(d * DAY).getUTCDay() === 1);
  return (
    <>
      {shown.map((d) => {
        const date = new Date(d * DAY);
        const weekend = [0, 6].includes(date.getUTCDay());
        return (
          <div
            key={d}
            className={cn(
              "absolute top-6 flex h-6 items-center justify-center border-l text-[11px] tabular",
              weekend ? "text-muted-foreground/60" : "text-muted-foreground",
              d === today && "font-semibold text-primary",
            )}
            style={{ left: (d - start) * px, width: zoom === "day" ? px : px * 7 }}
          >
            {zoom === "day" ? date.getUTCDate() : format.dateTime(date, { month: "numeric", day: "numeric", timeZone: "UTC" })}
          </div>
        );
      })}
    </>
  );
}

function TaskRow({
  task,
  span,
  depth,
  rollup,
  x,
  px,
  width,
  canEdit,
  dragging,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onActivate,
  onKeyboardAdjust,
}: {
  task: ViewTask;
  span: Span;
  depth: number;
  rollup: Span | null;
  x: (d: number) => number;
  px: number;
  width: number;
  canEdit: boolean;
  dragging: boolean;
  onPointerDown: (e: React.PointerEvent, task: ViewTask, mode: Drag["mode"]) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
  onActivate: () => void;
  onKeyboardAdjust: (mode: Drag["mode"], delta: number) => void;
}) {
  const tr = useTranslations("relations");
  const closed = isClosed(task);
  const barWidth = Math.max((span.end - span.start + 1) * px, 6);
  const single = !task.startDate || !task.dueDate;
  const handlers = { onPointerMove, onPointerUp, onPointerCancel: onPointerUp };
  const riskReasons = !closed && task.dependencyRisk?.atRisk ? task.dependencyRisk.reasons : [];
  const hasOverduePred = riskReasons.some((r) => r.reason === "predecessor_overdue");
  const riskLabel = (code: DependencyRiskReasonCode) =>
    tr(code === "predecessor_overdue" ? "riskReasons.predecessorOverdue" : code === "predecessor_after_due" ? "riskReasons.predecessorAfterDue" : "riskReasons.predecessorAfterStart");
  const riskTitle = riskReasons.map((r) => `${r.key} · ${riskLabel(r.reason)}${r.dueDate ? ` (${r.dueDate})` : ""}`).join("\n");
  return (
    <div className="group flex border-b last:border-b-0 hover:bg-muted/30" style={{ height: ROW }}>
      <Link
        href={`/tasks/${task.key}`}
        className="sticky start-0 z-[15] flex shrink-0 items-center gap-1.5 border-e bg-card pe-3 text-sm group-hover:bg-muted"
        style={{ width: LEFT, paddingInlineStart: 12 + depth * 16 }}
      >
        {depth > 0 && <CornerDownRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />}
        <StatusIcon status={task.status} />
        <span className="w-12 shrink-0 font-mono text-[11px] text-muted-foreground">{task.key}</span>
        <span className={cn("min-w-0 flex-1 truncate", closed && "text-muted-foreground line-through")}>{task.title}</span>
        {riskReasons.length > 0 && (
          <span
            title={riskTitle}
            className={cn(
              "inline-flex shrink-0 items-center gap-0.5 rounded border px-1 text-[10px] font-medium",
              hasOverduePred
                ? "border-red-500/35 bg-red-500/10 text-red-700 dark:text-red-400"
                : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400",
            )}
          >
            <AlertTriangle className="size-2.5" aria-hidden="true" />
            <span className="font-mono">{riskReasons[0].key}</span>
          </span>
        )}
        {task.subtasks && (
          <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground tabular">
            {task.subtasks.done}/{task.subtasks.total}
          </span>
        )}
        <UserAvatar user={task.assignee} size="xs" />
      </Link>
      <div className="relative" style={{ width }}>
        {rollup && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 h-6 -translate-y-1/2 rounded-md border border-dashed border-muted-foreground/45 bg-muted/25"
            style={{ left: x(rollup.start), width: Math.max((rollup.end - rollup.start + 1) * px, 6) }}
          />
        )}
        <div
          className={cn(
            "absolute top-1/2 z-10 flex h-6 -translate-y-1/2 items-center overflow-hidden rounded-md text-[11px] font-medium text-white shadow-sm",
            closed && "opacity-60",
            dragging && "ring-2 ring-primary ring-offset-1 ring-offset-card",
            !dragging && riskReasons.length > 0 && (hasOverduePred ? "ring-1 ring-red-500/80" : "ring-1 ring-amber-500/80"),
            single && "border border-dashed border-white/50",
          )}
          style={{ left: x(span.start), width: barWidth, backgroundColor: task.status.color }}
        >
          {canEdit && (
            <button
              type="button"
              aria-label="Resize start"
              aria-keyshortcuts="ArrowLeft ArrowRight"
              className="absolute inset-y-0 start-0 z-20 w-2 min-w-3 cursor-ew-resize touch-none select-none hover:bg-black/15 focus-visible:bg-black/25 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
              onPointerDown={(e) => onPointerDown(e, task, "start")}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  e.stopPropagation();
                  onKeyboardAdjust("start", e.key === "ArrowRight" ? 1 : -1);
                }
              }}
              {...handlers}
            />
          )}
          <div
            role="button"
            tabIndex={0}
            aria-label={`${task.key} ${task.title}`}
            aria-keyshortcuts={canEdit ? "Enter ArrowLeft ArrowRight" : "Enter"}
            title={riskTitle ? `${task.key} ${task.title}\n${riskTitle}` : `${task.key} ${task.title}`}
            className={cn(
              "flex h-full w-full items-center touch-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white",
              canEdit ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
            )}
            onPointerDown={(e) => onPointerDown(e, task, "move")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onActivate();
              } else if (canEdit && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
                e.preventDefault();
                onKeyboardAdjust("move", e.key === "ArrowRight" ? 1 : -1);
              }
            }}
            {...handlers}
          >
            <span className="truncate px-2.5 drop-shadow-sm">{barWidth > 60 ? task.title : ""}</span>
          </div>
          {canEdit && (
            <button
              type="button"
              aria-label="Resize end"
              aria-keyshortcuts="ArrowLeft ArrowRight"
              className="absolute inset-y-0 end-0 z-20 w-2 min-w-3 cursor-ew-resize touch-none select-none hover:bg-black/15 focus-visible:bg-black/25 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
              onPointerDown={(e) => onPointerDown(e, task, "end")}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  e.stopPropagation();
                  onKeyboardAdjust("end", e.key === "ArrowRight" ? 1 : -1);
                }
              }}
              {...handlers}
            />
          )}
        </div>
        {barWidth <= 60 && (
          <span className="pointer-events-none absolute top-1/2 -translate-y-1/2 truncate ps-1.5 text-[11px] text-muted-foreground" style={{ left: x(span.start) + barWidth, maxWidth: 220 }}>
            {task.title}
          </span>
        )}
      </div>
    </div>
  );
}
