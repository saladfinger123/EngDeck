"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations, type DateTimeFormatOptions } from "next-intl";
import { Clock, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAppData } from "@/components/app-data";
import { EmptyState } from "@/components/empty-state";
import { UserAvatar } from "@/components/user-avatar";
import { WorkLogDialog } from "@/components/work-log-dialog";
import type { ProjectWorkLogs } from "@/server/services/work-logs";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { useUrlState } from "../../tasks/use-url-state";
import { RANGES, type Range } from "./views/constants";

const ALL = "__all__";
const DAY = 86_400_000;

type Props = {
  projectKey: string;
  data: ProjectWorkLogs;
  range: Range;
  from: string | null;
  to: string | null;
  members: { id: number; displayName: string; username: string; avatarColor: string | null }[];
  tasks: { id: number; key: string; title: string }[];
  canEdit: boolean;
  canManage: boolean;
};

export function HoursPanel({ projectKey, data, range, from, to, members, tasks, canEdit, canManage }: Props) {
  const t = useTranslations("workLogs");
  const tc = useTranslations("common");
  const format = useFormatter();
  const { me } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const { params, update, pending } = useUrlState();
  const [open, setOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProjectWorkLogs["items"][number] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { summary, items } = data;
  const fmtDay = (d: string, opts: DateTimeFormatOptions = { month: "short", day: "numeric" }) => {
    const [y, m, day] = d.split("-").map(Number);
    return format.dateTime(new Date(y, m - 1, day), opts);
  };

  const days = (() => {
    if (!from || !to) return summary.byDay;
    const [fy, fm, fd] = from.split("-").map(Number);
    const [ty, tm, td] = to.split("-").map(Number);
    const start = Date.UTC(fy, fm - 1, fd) / DAY;
    const end = Date.UTC(ty, tm - 1, td) / DAY;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 62) return summary.byDay;
    const map = new Map(summary.byDay.map((d) => [d.date, d.hours]));
    return Array.from({ length: end - start + 1 }, (_, i) => {
      const d = new Date(Date.UTC(fy, fm - 1, fd + i));
      const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
      return { date, hours: map.get(date) ?? 0 };
    });
  })();
  const maxDay = Math.max(1, ...days.map((d) => d.hours));
  const maxUser = Math.max(1, ...summary.byUser.map((u) => u.hours));
  const maxTask = Math.max(1, ...summary.byTask.map((u) => u.hours));

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/work-logs/${deleteTarget.id}`, { method: "DELETE" });
      toast.success(t("deleted"));
      setDeleteTarget(null);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className={cn("space-y-5 transition-opacity", pending && "opacity-60")}>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="inline-flex w-fit rounded-lg border bg-muted/50 p-0.5">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={range === r}
              onClick={() => update({ range: r === "month" ? null : r, from: null, to: null })}
              className={cn("h-7 rounded-md px-2.5 text-sm", range === r ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {t(`range.${r}`)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            aria-label={t("from")}
            value={from ?? ""}
            onChange={(e) => update({ range: "custom", from: e.target.value || null, to: to ?? e.target.value })}
            className="h-8 w-36"
          />
          <span className="text-muted-foreground">–</span>
          <Input
            type="date"
            aria-label={t("to")}
            value={to ?? ""}
            onChange={(e) => update({ range: "custom", to: e.target.value || null, from: from ?? e.target.value })}
            className="h-8 w-36"
          />
          <Select value={params.get("user") ?? ALL} onValueChange={(v) => update({ user: v === ALL ? null : v })}>
            <SelectTrigger size="sm" className={cn("h-8", params.get("user") && "border-primary/40 bg-primary/5")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t("everyone")}</SelectItem>
              {members.map((m) => (
                <SelectItem key={m.id} value={String(m.id)}>
                  <UserAvatar user={m} size="xs" />
                  {m.displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {canEdit && (
          <Button className="lg:ml-auto" onClick={() => setOpen(true)}>
            <Plus aria-hidden="true" />
            {t("log")}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("total")} value={`${summary.totalHours}h`} sub={t("entries", { count: items.length })} highlight />
        <Stat label={t("allTime")} value={`${summary.allTimeHours}h`} />
        <Stat label={t("estimate")} value={`${summary.estimateHours}h`} />
        <Stat label={t("byMember")} value={String(summary.byUser.length)} sub={summary.byUser[0]?.user.displayName} />
      </div>

      {items.length === 0 ? (
        <EmptyState icon={Clock} description={t("emptyRange")} />
      ) : (
        <>
          <section className="rounded-xl border bg-card p-4">
            <h3 className="mb-3 text-sm font-medium">{t("daily")}</h3>
            <div className="flex h-36 items-end gap-[3px] overflow-x-auto">
              {days.map((d) => (
                <div key={d.date} className="group flex h-full min-w-2 flex-1 flex-col items-center justify-end gap-1" title={`${fmtDay(d.date)} · ${d.hours}h`}>
                  <span className="text-[10px] text-muted-foreground tabular opacity-0 group-hover:opacity-100">{d.hours || ""}</span>
                  <div
                    className={cn("w-full rounded-t-sm", d.hours ? "bg-primary/80 group-hover:bg-primary" : "bg-muted")}
                    style={{ height: d.hours ? `${Math.max(4, (d.hours / maxDay) * 100)}%` : 2 }}
                  />
                </div>
              ))}
            </div>
            {days.length > 1 && (
              <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground tabular">
                <span>{fmtDay(days[0].date)}</span>
                <span>{fmtDay(days[days.length - 1].date)}</span>
              </div>
            )}
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="rounded-xl border bg-card p-4">
              <h3 className="mb-3 text-sm font-medium">{t("byMember")}</h3>
              <ul className="space-y-3">
                {summary.byUser.map((u) => (
                  <li key={u.user.id} className="flex items-center gap-3">
                    <UserAvatar user={u.user} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate">{u.user.displayName}</span>
                        <span className="font-medium tabular">{u.hours}h</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                        <progress value={u.hours} max={maxUser} aria-label={`${u.user.displayName}: ${u.hours}h`} className="sr-only" />
                        <div className="h-full rounded-full bg-chart-2" style={{ width: `${(u.hours / maxUser) * 100}%` }} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
            <section className="rounded-xl border bg-card p-4">
              <h3 className="mb-3 text-sm font-medium">{t("byTask")}</h3>
              <ul className="space-y-3">
                {summary.byTask.slice(0, 8).map((x) => (
                  <li key={x.task?.id ?? "none"} className="text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      {x.task ? (
                        <Link href={`/tasks/${x.task.key}`} className="flex min-w-0 items-baseline gap-2 hover:underline">
                          <span className="shrink-0 font-mono text-xs text-muted-foreground">{x.task.key}</span>
                          <span className="truncate">{x.task.title}</span>
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">{t("noTask")}</span>
                      )}
                      <span className="shrink-0 font-medium tabular">{x.hours}h</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                      <progress
                        value={x.hours}
                        max={maxTask}
                        aria-label={`${x.task ? `${x.task.key} ${x.task.title}` : t("noTask")}: ${x.hours}h`}
                        className="sr-only"
                      />
                      <div className="h-full rounded-full bg-chart-3" style={{ width: `${(x.hours / maxTask) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="overflow-hidden rounded-xl border bg-card">
            <h3 className="border-b px-4 py-3 text-sm font-medium">{t("list")}</h3>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-28 pl-4">{t("date")}</TableHead>
                  <TableHead className="w-36">{t("member")}</TableHead>
                  <TableHead>{t("task")}</TableHead>
                  <TableHead className="w-20 text-right">{t("hours")}</TableHead>
                  <TableHead className="w-12 pr-4" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="pl-4 text-sm tabular">{fmtDay(i.workDate, { dateStyle: "medium" })}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2 text-sm">
                        <UserAvatar user={i.user} size="xs" />
                        <span className="truncate">{i.user.displayName}</span>
                      </span>
                    </TableCell>
                    <TableCell className="max-w-0">
                      <div className="truncate text-sm">
                        {i.task ? (
                          <Link href={`/tasks/${i.task.key}`} className="hover:underline">
                            <span className="mr-2 font-mono text-xs text-muted-foreground">{i.task.key}</span>
                            {i.task.title}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">{t("noTask")}</span>
                        )}
                      </div>
                      {i.note && <p className="truncate text-xs text-muted-foreground">{i.note}</p>}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular">{i.hours}h</TableCell>
                    <TableCell className="pr-4">
                      {(i.user.id === me.id || canManage) && canEdit && (
                        <Button variant="ghost" size="icon-sm" aria-label={tc("delete")} onClick={() => setDeleteTarget(i)}>
                          <Trash2 aria-hidden="true" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        </>
      )}
      {open && <WorkLogDialog open={open} onOpenChange={setOpen} projectKey={projectKey} tasks={tasks} />}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteConfirm")}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget ? `${fmtDay(deleteTarget.workDate, { dateStyle: "medium" })} · ${deleteTarget.user.displayName} · ${deleteTarget.hours}h` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
            >
              {deleting && <Loader2 className="animate-spin" aria-hidden="true" />}
              {deleting ? tc("deleting") : tc("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Stat({ label, value, sub, highlight }: { label: string; value: string; sub?: string; highlight?: boolean }) {
  return (
    <div className={cn("rounded-xl border bg-card p-4", highlight && "border-primary/30 bg-primary/5")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular">{value}</p>
      {sub && <p className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}
