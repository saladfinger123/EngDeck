"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { BoardView } from "./board-view";
import type { CalendarView } from "./calendar-view";
import type { TimelineView } from "./timeline-view";

const Board = dynamic(() => import("./board-view").then((m) => m.BoardView), {
  loading: () => <div className="h-40 animate-pulse rounded-lg bg-muted/40" aria-hidden />,
});
const Timeline = dynamic(() => import("./timeline-view").then((m) => m.TimelineView), {
  loading: () => <div className="h-40 animate-pulse rounded-lg bg-muted/40" aria-hidden />,
});
const Calendar = dynamic(() => import("./calendar-view").then((m) => m.CalendarView), {
  loading: () => <div className="h-40 animate-pulse rounded-lg bg-muted/40" aria-hidden />,
});

export function LazyBoardView(props: ComponentProps<typeof BoardView>) {
  return <Board {...props} />;
}
export function LazyTimelineView(props: ComponentProps<typeof TimelineView>) {
  return <Timeline {...props} />;
}
export function LazyCalendarView(props: ComponentProps<typeof CalendarView>) {
  return <Calendar {...props} />;
}
