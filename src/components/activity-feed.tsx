"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { Bot, FileText } from "lucide-react";
import { RelativeTime } from "@/components/date-label";
import { UserAvatar } from "@/components/user-avatar";
import type { ActivityDTO } from "@/server/services/activity";
import { metaLabel } from "@/lib/labels";
import { cn } from "@/lib/utils";

type Ref = { id: number; label: string; key?: string } | null;
const META_FIELDS: Record<string, "status" | "type" | "priority"> = { status: "status", type: "type", priority: "priority" };
const DATE_FIELDS = new Set(["startDate", "dueDate", "endDate", "waitingSince", "nextFollowUpDate"]);

function useChangeValue() {
  const t = useTranslations();
  const format = useFormatter();
  return (field: string, value: unknown): string => {
    if (value == null || value === "") return t("common.none");
    if (typeof value === "object") {
      const ref = value as NonNullable<Ref>;
      const kind = META_FIELDS[field];
      return kind ? metaLabel(t, kind, { key: ref.key, name: ref.label }) : ref.label;
    }
    if (DATE_FIELDS.has(field) && typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split("-").map(Number);
      return format.dateTime(new Date(y, m - 1, d), { dateStyle: "medium" });
    }
    if (field === "estimateHours") return `${Number(value)}h`;
    return String(value);
  };
}

function useFieldName() {
  const t = useTranslations("activity.fields");
  return (field: string) => (t.has(field as never) ? t(field as never) : field);
}

export function ActivityText({ item }: { item: ActivityDTO }) {
  const t = useTranslations("activity");
  const fieldName = useFieldName();
  const value = useChangeValue();
  const meta = (item.meta ?? {}) as Record<string, string | number | undefined>;
  if (item.entityType === "doc") {
    if (item.action === "created") return <>{t("docCreated")}</>;
    if (item.action === "deleted") return <>{t("docDeleted", { title: String(meta.title ?? "") })}</>;
    return <>{t("docUpdated")}</>;
  }
  if (item.action === "handoff_created") return <>{t("handoff_created", { name: String(meta.toName ?? "—"), round: String(meta.round ?? "") })}</>;
  if (item.action === "doc_linked" || item.action === "doc_unlinked") return <>{t(item.action, { title: String(meta.title ?? "") })}</>;
  if (item.action === "updated" && item.changes.length) {
    if (item.changes.length === 1) {
      const c = item.changes[0];
      const showValues = c.field !== "description" && c.field !== "completionCriteria";
      return (
        <>
          {t("updated", { field: fieldName(c.field) })}
          {showValues && (
            <span className="text-muted-foreground">
              {" "}
              <span className="text-foreground/80">{value(c.field, c.from)}</span> →{" "}
              <span className="font-medium text-foreground">{value(c.field, c.to)}</span>
            </span>
          )}
        </>
      );
    }
    return <>{t("updatedMany", { count: item.changes.length })}</>;
  }
  if (item.action === "created") return <>{item.entityType === "project" ? t("createdProject") : t("created")}</>;
  if (item.action === "work_logged") return <>{t("work_logged", { hours: Number(meta.hours ?? 0) })}</>;
  if (item.action === "dependency_added") return <>{t("dependency_added", { key: String(meta.key ?? "") })}</>;
  const milestoneActions = ["milestone_created", "milestone_updated", "milestone_closed", "milestone_reopened", "milestone_deleted"] as const;
  const ms = milestoneActions.find((a) => a === item.action);
  if (ms) return <>{t(ms, { name: String(meta.name ?? "") })}</>;
  const action = item.action as Parameters<typeof t>[0];
  return <>{t.has(action) && typeof t.raw(action) === "string" ? t(action) : item.action}</>;
}

export function ActivityChanges({ item }: { item: ActivityDTO }) {
  const fieldName = useFieldName();
  const value = useChangeValue();
  if (item.action !== "updated" || item.changes.length < 2) return null;
  return (
    <ul className="mt-1.5 space-y-1 border-l-2 pl-3 text-xs text-muted-foreground">
      {item.changes.map((c, i) => (
        <li key={i}>
          <span className="text-foreground/80">{fieldName(c.field)}</span>
          {c.field !== "description" && c.field !== "completionCriteria" && (
            <>
              : {value(c.field, c.from)} → <span className="text-foreground">{value(c.field, c.to)}</span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Feed of change-log entries. `withTarget` shows which task/project each entry is about. */
export function ActivityFeed({ items, withTarget, className }: { items: ActivityDTO[]; withTarget?: boolean; className?: string }) {
  const t = useTranslations("common");
  return (
    <ol className={cn("space-y-4", className)}>
      {items.map((item) => (
        <li key={item.id} className="flex gap-3">
          <UserAvatar user={item.actor} size="sm" className="mt-0.5" />
          <div className="min-w-0 flex-1 text-sm leading-relaxed">
            <span className="font-medium">{item.actor?.displayName ?? "—"}</span>{" "}
            <ActivityText item={item} />
            {item.viaAgent && (
              <span className="ml-1.5 inline-flex items-center gap-1 rounded border border-agent/25 bg-agent/10 px-1.5 py-0.5 align-middle text-[10px] font-medium text-agent">
                <Bot className="size-3" />
                {t("agent")}
              </span>
            )}
            {withTarget && item.task && (
              <Link href={`/tasks/${item.task.key}`} className="mt-0.5 flex min-w-0 items-center gap-1.5 text-muted-foreground hover:text-foreground">
                <span className="font-mono text-xs">{item.task.key}</span>
                <span className="truncate">{item.task.title}</span>
              </Link>
            )}
            {withTarget && !item.task && item.project && item.entityType === "project" && (
              <Link
                href={item.action === "weekly_report" ? `/projects/${item.project.key}?tab=reports` : `/projects/${item.project.key}`}
                className="mt-0.5 block truncate text-muted-foreground hover:text-foreground"
              >
                {item.project.name}
              </Link>
            )}
            {withTarget && item.doc && !item.doc.deleted && (
              <Link href={`/docs/${item.doc.id}`} className="mt-0.5 flex min-w-0 items-center gap-1.5 text-muted-foreground hover:text-foreground">
                <FileText className="size-3.5 shrink-0" />
                <span className="truncate">{item.doc.title}</span>
              </Link>
            )}
            <ActivityChanges item={item} />
            <RelativeTime date={item.createdAt} className="mt-0.5 block text-xs text-muted-foreground" />
          </div>
        </li>
      ))}
    </ol>
  );
}
