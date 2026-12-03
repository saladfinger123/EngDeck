"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FolderKanban,
  Loader2,
  RefreshCw,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAppData } from "@/components/app-data";
import { EmptyState } from "@/components/empty-state";
import { RichTextView } from "@/components/rich-text/viewer";
import { UserAvatar } from "@/components/user-avatar";
import { api } from "@/lib/api-client";
import { markdownToTiptap } from "@/lib/markdown";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import type { ProposalDTO, ProposalStatus } from "@/server/services/proposals";

type FilterStatus = "pending" | "all" | "applied" | "rejected" | "failed";

type BatchGroup = {
  batchId: string;
  batchTitle: string | null;
  createdAt: Date | string;
  proposer: ProposalDTO["proposer"];
  project: ProposalDTO["project"];
  items: ProposalDTO[];
};

const STATUS_STYLE: Record<ProposalStatus, string> = {
  pending: "border-agent/40 bg-agent/10 text-agent",
  applied: "border-success/40 bg-success/10 text-success",
  rejected: "border-muted-foreground/30 bg-muted text-muted-foreground",
  failed: "border-destructive/40 bg-destructive/10 text-destructive",
  withdrawn: "border-border bg-muted/60 text-muted-foreground",
};

const MARKDOWN_FIELDS = new Set(["markdown", "description", "detail", "contentText", "completionCriteria"]);

function formatPreviewValue(val: unknown): string {
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "string") return val;
  if (typeof val === "boolean" || typeof val === "number") return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function resultHref(item: ProposalDTO): string | null {
  const ref = item.resultRef;
  if (!ref) return null;
  if (ref.startsWith("doc:")) return `/docs/${ref.slice(4)}`;
  if (/^[A-Z][A-Z0-9]*-\d+$/.test(ref)) return `/tasks/${ref}`;
  if (ref.startsWith("followUp:") && item.targetRef && /^[A-Z][A-Z0-9]*-\d+$/.test(item.targetRef)) {
    return `/tasks/${item.targetRef}?tab=followUps`;
  }
  return null;
}

function hasTempRefValue(v: unknown): boolean {
  return typeof v === "string" && v.trim().startsWith("$");
}

export function ProposalsPanel({
  initialItems,
  initialPendingCount,
  onPendingCountChange,
}: {
  initialItems: ProposalDTO[];
  initialPendingCount: number;
  onPendingCountChange: (count: number) => void;
}) {
  const t = useTranslations("inbox.proposals");
  const tc = useTranslations("common");
  const format = useFormatter();
  const router = useRouter();
  const { me } = useAppData();
  const apiError = useApiError();

  const [filter, setFilter] = useState<FilterStatus>("pending");
  const [items, setItems] = useState<ProposalDTO[]>(initialItems);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [expandedDiffs, setExpandedDiffs] = useState<Set<number>>(() => new Set());

  const [batchDialog, setBatchDialog] = useState<{
    batchId: string;
    batchTitle: string;
    decision: "approve" | "reject";
    count: number;
  } | null>(null);
  const [reviewNote, setReviewNote] = useState("");

  async function reload(nextFilter: FilterStatus = filter) {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/proposals?status=${nextFilter}&pageSize=100`, {
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error?.message ?? res.statusText);
      }
      const nextItems = (json?.data ?? []) as ProposalDTO[];
      const pendingCount = Number(json?.meta?.pendingCount ?? initialPendingCount);
      setItems(nextItems);
      onPendingCountChange(pendingCount);
    } catch (err) {
      apiError.show(err);
    } finally {
      setLoading(false);
    }
  }

  function changeFilter(next: FilterStatus) {
    setFilter(next);
    void reload(next);
  }

  const batches = useMemo<BatchGroup[]>(() => {
    const map = new Map<string, BatchGroup>();
    for (const item of items) {
      let g = map.get(item.batchId);
      if (!g) {
        g = {
          batchId: item.batchId,
          batchTitle: item.batchTitle,
          createdAt: item.createdAt,
          proposer: item.proposer,
          project: item.project,
          items: [],
        };
        map.set(item.batchId, g);
      }
      g.items.push(item);
    }
    const groups = [...map.values()];
    for (const g of groups) {
      g.items.sort((a, b) => a.seq - b.seq || a.id - b.id);
    }
    return groups;
  }, [items]);

  async function handleSingle(item: ProposalDTO, decision: "approve" | "reject") {
    setBusyKey(`item:${item.id}:${decision}`);
    try {
      const updated = await api<ProposalDTO>(`/proposals/${item.id}`, {
        method: "PATCH",
        body: { decision },
      });
      if (updated.status === "failed") {
        toast.error(updated.errorMessage || t("failedToast"));
      } else {
        toast.success(decision === "approve" ? t("approvedToast") : t("rejectedToast"));
      }
      await reload(filter);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleWithdraw(item: ProposalDTO) {
    setBusyKey(`item:${item.id}:withdraw`);
    try {
      await api(`/proposals/${item.id}`, { method: "DELETE" });
      toast.success(t("withdrawnToast"));
      await reload(filter);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleBatchConfirm() {
    if (!batchDialog) return;
    const { batchId, decision } = batchDialog;
    setBusyKey(`batch:${batchId}:${decision}`);
    try {
      const res = await api<{
        batchId: string;
        summary: { applied: number; rejected: number; failed: number };
      }>("/proposals/batch", {
        method: "PATCH",
        body: {
          batchId,
          decision,
          ...(reviewNote.trim() ? { reviewNote: reviewNote.trim() } : {}),
        },
      });
      if (decision === "approve") {
        toast.success(
          t("batchAppliedToast", {
            applied: res.summary.applied,
            failed: res.summary.failed,
          }),
        );
      } else {
        toast.success(t("batchRejectedToast", { rejected: res.summary.rejected }));
      }
      setBatchDialog(null);
      setReviewNote("");
      await reload(filter);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setBusyKey(null);
    }
  }

  function toggleExpand(id: number) {
    setExpandedDiffs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const filters: FilterStatus[] = ["pending", "all", "applied", "rejected", "failed"];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("filterLabel")}>
          {filters.map((f) => (
            <Button
              key={f}
              type="button"
              size="sm"
              variant={filter === f ? "secondary" : "ghost"}
              className={cn(
                "h-8 text-xs",
                filter === f && f === "pending" && "border border-agent/35 bg-agent/10 text-agent",
              )}
              onClick={() => changeFilter(f)}
            >
              {t(`filters.${f}`)}
            </Button>
          ))}
        </div>
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" disabled={loading} onClick={() => void reload(filter)}>
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          {tc("refresh")}
        </Button>
      </div>

      {batches.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title={t(`empty.${filter}.title`)}
          description={t(`empty.${filter}.description`)}
        />
      ) : (
        <div className="space-y-4">
          {batches.map((batch) => {
            const pendingItems = batch.items.filter((i) => i.status === "pending");
            const batchLabel = batch.batchTitle || batch.batchId;
            return (
              <section
                key={batch.batchId}
                className="overflow-hidden rounded-xl border border-agent/25 bg-card"
              >
                <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 bg-muted/35 px-4 py-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded border border-agent/30 bg-agent/10 px-1.5 py-0.5 text-[11px] font-medium text-agent">
                        <Sparkles className="size-3" />
                        {tc("agent")}
                      </span>
                      <h2 className="truncate text-sm font-semibold">{batchLabel}</h2>
                      <span className="font-mono text-[11px] text-muted-foreground">{batch.batchId}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {batch.project && (
                        <Link
                          href={`/projects/${batch.project.key}`}
                          className="inline-flex items-center gap-1 font-medium text-foreground/85 hover:underline"
                        >
                          <FolderKanban className="size-3" />
                          <span className="font-mono">{batch.project.key}</span>
                          <span>· {batch.project.name}</span>
                        </Link>
                      )}
                      {batch.proposer && (
                        <span className="inline-flex items-center gap-1.5">
                          <UserAvatar user={batch.proposer} size="xs" />
                          {batch.proposer.displayName}
                        </span>
                      )}
                      <time className="tabular">
                        {format.dateTime(new Date(batch.createdAt), { dateStyle: "medium", timeStyle: "short" })}
                      </time>
                      <span className="tabular">{t("itemCount", { count: batch.items.length })}</span>
                    </div>
                  </div>
                  {pendingItems.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyKey !== null}
                        onClick={() => {
                          setReviewNote("");
                          setBatchDialog({
                            batchId: batch.batchId,
                            batchTitle: batchLabel,
                            decision: "reject",
                            count: pendingItems.length,
                          });
                        }}
                      >
                        <X className="size-3.5" />
                        {t("rejectAll")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="bg-agent text-agent-foreground hover:bg-agent/90"
                        disabled={busyKey !== null}
                        onClick={() => {
                          setReviewNote("");
                          setBatchDialog({
                            batchId: batch.batchId,
                            batchTitle: batchLabel,
                            decision: "approve",
                            count: pendingItems.length,
                          });
                        }}
                      >
                        <CheckCheck className="size-3.5" />
                        {t("applyAll", { count: pendingItems.length })}
                      </Button>
                    </div>
                  )}
                </header>

                <ol className="divide-y divide-border/70">
                  {batch.items.map((item) => {
                    const isPending = item.status === "pending";
                    const canWithdraw = isPending && (item.proposerUserId === me.id || me.role === "super_admin");
                    const href = resultHref(item);
                    const fields = item.diffPreview?.fields ?? [];
                    const expanded = expandedDiffs.has(item.id);
                    const hasLongContent = fields.some(
                      (f) =>
                        (typeof f.after === "string" && f.after.length > 100) ||
                        (typeof f.before === "string" && f.before.length > 100),
                    );
                    const markdownField = fields.find(
                      (f) => MARKDOWN_FIELDS.has(f.field) && typeof f.after === "string" && f.after.trim().length > 0,
                    );

                    return (
                      <li key={item.id} className="space-y-2.5 px-4 py-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] text-muted-foreground tabular">
                                #{item.seq + 1}
                              </span>
                              <span className="specimen-plate text-foreground">
                                {t(`operations.${item.operation}`)}
                              </span>
                              {item.tempId && (
                                <span className="inline-flex items-center rounded border border-agent/35 bg-agent/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-agent">
                                  {t("definesTempId", { id: item.tempId })}
                                </span>
                              )}
                              {item.targetRef && (
                                <span
                                  className={cn(
                                    "inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[11px]",
                                    hasTempRefValue(item.targetRef)
                                      ? "border-agent/35 bg-agent/10 text-agent"
                                      : "border-border bg-muted/60 text-muted-foreground",
                                  )}
                                >
                                  → {item.targetRef}
                                </span>
                              )}
                              <span className={cn("inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium", STATUS_STYLE[item.status])}>
                                {t(`status.${item.status}`)}
                              </span>
                              {href && item.resultRef && (
                                <Link
                                  href={href}
                                  className="inline-flex items-center gap-1 rounded border border-success/35 bg-success/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-success hover:underline"
                                >
                                  {item.resultRef}
                                  <ExternalLink className="size-3" />
                                </Link>
                              )}
                            </div>
                            <p className="text-sm font-medium text-foreground">
                              {item.diffPreview?.summary || item.title}
                            </p>
                          </div>

                          {isPending && (
                            <div className="flex shrink-0 items-center gap-1.5">
                              {canWithdraw && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  disabled={busyKey !== null}
                                  onClick={() => void handleWithdraw(item)}
                                  title={t("withdraw")}
                                >
                                  {busyKey === `item:${item.id}:withdraw` ? (
                                    <Loader2 className="size-3.5 animate-spin" />
                                  ) : (
                                    <Undo2 className="size-3.5" />
                                  )}
                                  <span className="hidden sm:inline">{t("withdraw")}</span>
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={busyKey !== null}
                                onClick={() => void handleSingle(item, "reject")}
                              >
                                {busyKey === `item:${item.id}:reject` ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  <X className="size-3.5" />
                                )}
                                {t("reject")}
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                className="bg-agent text-agent-foreground hover:bg-agent/90"
                                disabled={busyKey !== null}
                                onClick={() => void handleSingle(item, "approve")}
                              >
                                {busyKey === `item:${item.id}:approve` ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  <Check className="size-3.5" />
                                )}
                                {t("approve")}
                              </Button>
                            </div>
                          )}
                        </div>

                        {item.errorMessage && (
                          <div className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                            <span>{item.errorMessage}</span>
                          </div>
                        )}

                        {item.reviewNote && (
                          <p className="text-xs text-muted-foreground">
                            {t("reviewNoteLabel")}: {item.reviewNote}
                          </p>
                        )}

                        {fields.length > 0 && (
                          <div className="rounded-lg border border-border/70 bg-muted/25 p-2.5 text-xs">
                            <div className="space-y-1.5">
                              {fields.slice(0, expanded ? fields.length : 4).map((f) => {
                                const tempLinked = hasTempRefValue(f.after);
                                return (
                                  <div key={f.field} className="grid gap-1 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:items-baseline">
                                    <span className="truncate font-mono text-[11px] text-muted-foreground" title={f.field}>
                                      {f.field}
                                    </span>
                                    <div className="min-w-0 break-words">
                                      {f.before !== null && f.before !== undefined ? (
                                        <span className="inline-flex flex-wrap items-center gap-1.5">
                                          <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground line-through">
                                            {formatPreviewValue(f.before)}
                                          </span>
                                          <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
                                          <span
                                            className={cn(
                                              "rounded px-1.5 py-0.5 font-medium",
                                              tempLinked
                                                ? "border border-agent/35 bg-agent/10 font-mono text-agent"
                                                : "bg-primary/10 text-foreground",
                                            )}
                                          >
                                            {formatPreviewValue(f.after)}
                                          </span>
                                        </span>
                                      ) : (
                                        <span
                                          className={cn(
                                            "whitespace-pre-wrap text-foreground/90",
                                            tempLinked && "inline-block rounded border border-agent/35 bg-agent/10 px-1.5 py-0.5 font-mono text-agent",
                                          )}
                                        >
                                          {formatPreviewValue(f.after)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {expanded && markdownField && typeof markdownField.after === "string" && (
                              <div className="mt-2.5 rounded-md border bg-card p-3">
                                <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                                  {t("markdownPreview")}
                                </p>
                                <RichTextView
                                  content={markdownToTiptap(markdownField.after)}
                                  className="text-xs"
                                />
                              </div>
                            )}

                            {(fields.length > 4 || hasLongContent || markdownField) && (
                              <button
                                type="button"
                                onClick={() => toggleExpand(item.id)}
                                className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                              >
                                {expanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                                {expanded ? t("collapsePreview") : t("expandPreview", { count: fields.length })}
                              </button>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>
            );
          })}
        </div>
      )}

      <AlertDialog open={batchDialog !== null} onOpenChange={(o) => !o && busyKey === null && setBatchDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {batchDialog?.decision === "approve"
                ? t("confirmApplyTitle", { count: batchDialog.count })
                : t("confirmRejectTitle", { count: batchDialog?.count ?? 0 })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {batchDialog?.decision === "approve"
                ? t("confirmApplyBody", { title: batchDialog.batchTitle })
                : t("confirmRejectBody", { title: batchDialog?.batchTitle ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="proposal-review-note" className="text-xs">
              {t("reviewNoteOptional")}
            </Label>
            <Textarea
              id="proposal-review-note"
              rows={2}
              maxLength={1000}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder={t("reviewNotePlaceholder")}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyKey !== null}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant={batchDialog?.decision === "reject" ? "destructive" : "default"}
              className={batchDialog?.decision === "approve" ? "bg-agent text-agent-foreground hover:bg-agent/90" : undefined}
              disabled={busyKey !== null}
              onClick={(e) => {
                e.preventDefault();
                void handleBatchConfirm();
              }}
            >
              {busyKey !== null && <Loader2 className="size-3.5 animate-spin" />}
              {batchDialog?.decision === "approve"
                ? t("applyAll", { count: batchDialog.count })
                : t("rejectAll")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
