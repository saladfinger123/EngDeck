"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowUpRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { RichTextView, isRichEmpty } from "@/components/rich-text/viewer";
import { PriorityIcon, StatusBadge } from "@/components/task-badges";
import { metaLabel } from "@/lib/labels";
import type { TaskDTO } from "@/server/services/tasks";

type Props = { task: TaskDTO | null; returnHref: string; onClose: () => void; onExpand: () => void };

function dateLabel(value: Date | string | null, locale: string) {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value.length === 10 ? value + "T12:00:00" : value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
}

export function ProjectTaskPreview({ task, returnHref, onClose, onExpand }: Props) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <Sheet open={!!task} onOpenChange={(open) => { if (!open) onClose(); }}>
      {task && <SheetContent side="right" showCloseButton={false} className="gap-0 overscroll-contain p-0" style={{ width: "min(100vw, 42rem)", maxWidth: "100vw" }}>
        <SheetHeader className="border-b px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-xs text-muted-foreground">{task.key}</span>
            <Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label={t("common.close")} onClick={onClose}><X className="size-4" /></Button>
          </div>
          <SheetTitle className="break-words text-lg leading-snug">{task.title}</SheetTitle>
          <SheetDescription>{t("tasks.table.preview")}</SheetDescription>
          <Button asChild className="mt-3 min-h-11 self-start">
            <Link href={"/tasks/" + task.key + "?from=" + encodeURIComponent(returnHref)} onClick={onExpand}><ArrowUpRight className="size-4" />{t("tasks.table.openFull")}</Link>
          </Button>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={task.status} />
            {task.priority && <span className="inline-flex items-center gap-1.5 text-sm"><PriorityIcon priority={task.priority} />{metaLabel(t, "priority", task.priority)}</span>}
          </div>
          <dl className="grid grid-cols-2 gap-x-5 gap-y-4 text-sm">
            <div><dt className="text-muted-foreground">{t("tasks.fields.assignee")}</dt><dd className="mt-1">{task.assignee?.displayName ?? t("common.unassigned")}</dd></div>
            <div><dt className="text-muted-foreground">{t("tasks.fields.dueDate")}</dt><dd className="mt-1">{dateLabel(task.dueDate, locale)}</dd></div>
            <div><dt className="text-muted-foreground">{t("tasks.fields.nextFollowUpDate")}</dt><dd className="mt-1">{dateLabel(task.nextFollowUpDate, locale)}</dd></div>
            {task.parent && <div><dt className="text-muted-foreground">{t("tasks.table.parent")}</dt><dd className="mt-1 font-mono text-xs">{task.parent.key}</dd></div>}
          </dl>
          <section className="space-y-2 border-t pt-5">
            <h3 className="font-medium">{t("tasks.fields.description")}</h3>
            {isRichEmpty(task.description) ? <p className="text-sm text-muted-foreground">{t("tasks.detail.noDescription")}</p> : <RichTextView content={task.description} />}
          </section>
          {task.nextAction && <section className="space-y-2 border-t pt-5"><h3 className="font-medium">{t("tasks.fields.nextAction")}</h3><p className="whitespace-pre-wrap text-sm">{task.nextAction}</p></section>}
          {task.completionCriteria && <section className="space-y-2 border-t pt-5"><h3 className="font-medium">{t("tasks.fields.completionCriteria")}</h3><p className="whitespace-pre-wrap text-sm">{task.completionCriteria}</p></section>}
          {task.latestProgress && <section className="space-y-2 border-t pt-5"><h3 className="font-medium">{t("tasks.plan.latestProgress")}</h3><p className="whitespace-pre-wrap text-sm">{task.latestProgress.summary}</p></section>}
        </div>
      </SheetContent>}
    </Sheet>
  );
}
