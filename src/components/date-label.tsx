"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import { CalendarClock } from "lucide-react";
import { cn } from "@/lib/utils";
import { daysFromToday } from "@/lib/labels";

/** Due date with colour-coded urgency. */
export function DueDate({
  date,
  closed,
  showIcon,
  className,
}: {
  date: string | null;
  closed?: boolean;
  showIcon?: boolean;
  className?: string;
}) {
  const t = useTranslations("common");
  const format = useFormatter();
  if (!date) return <span className={cn("text-muted-foreground/60", className)}>—</span>;
  const diff = daysFromToday(date);
  const [y, m, d] = date.split("-").map(Number);
  const value = new Date(y, m - 1, d);
  const sameYear = value.getFullYear() === new Date().getFullYear();
  const label =
    diff === 0
      ? t("today")
      : diff === 1
        ? t("tomorrow")
        : diff === -1
          ? t("yesterday")
          : format.dateTime(value, sameYear ? { month: "short", day: "numeric" } : { dateStyle: "medium" });
  const tone = closed
    ? "text-muted-foreground"
    : diff < 0
      ? "text-destructive font-medium"
      : diff <= 2
        ? "text-warning font-medium"
        : "text-muted-foreground";
  return (
    <time dateTime={date} className={cn("inline-flex items-center gap-1 whitespace-nowrap text-sm tabular", tone, className)}>
      {showIcon && <CalendarClock className="size-3.5" aria-hidden="true" />}
      {label}
    </time>
  );
}

export function RelativeTime({ date, className }: { date: Date | string; className?: string }) {
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const value = typeof date === "string" ? new Date(date) : date;
  return (
    <time
      dateTime={value.toISOString()}
      title={format.dateTime(value, { dateStyle: "medium", timeStyle: "short" })}
      className={cn("whitespace-nowrap", className)}
    >
      {format.relativeTime(value, now)}
    </time>
  );
}
