"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { WeeklyReports } from "./weekly-reports";

const Reports = dynamic(() => import("./weekly-reports").then((m) => m.WeeklyReports), {
  loading: () => <div className="h-40 animate-pulse rounded-lg bg-muted/40" aria-hidden />,
});

export function LazyWeeklyReports(props: ComponentProps<typeof WeeklyReports>) {
  return <Reports {...props} />;
}
