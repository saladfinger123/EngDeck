"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  FileSearch2,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { DocNoBadge } from "@/components/docs/doc-badges";
import { countSpaceDocs, filterVisibleDocProjects, type TreeData } from "@/components/docs/tree";
import {
  buildCustomLintPrompt,
  type CustomLintFocus,
  type CustomLintOutputMode,
  type DocLintIssue,
  type DocLintSeverity,
} from "@/lib/doc-lint";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import type { ProjectDocLintResponse } from "@/server/services/doc-lint";

const FOCUS_OPTIONS: CustomLintFocus[] = ["conflicts", "unarchived_done", "pinned_bloat"];
const OUTPUT_MODES: CustomLintOutputMode[] = ["report_only", "append_log", "create_draft"];

type LintProjectOption = {
  id: number;
  key: string;
  name: string;
  status: string;
  docCount: number;
};

export function DocLintDialogButton({
  defaultProjectKey,
  variant = "outline",
}: {
  defaultProjectKey?: string;
  variant?: "outline" | "secondary" | "ghost";
}) {
  const t = useTranslations("docs.lint");
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button type="button" variant={variant} size="sm" onClick={() => setOpen(true)}>
        <FileSearch2 className="size-4" />
        {t("button")}
      </Button>
      <DocLintDialog open={open} onOpenChange={setOpen} defaultProjectKey={defaultProjectKey} />
    </>
  );
}

export function DocLintDialog({
  open,
  onOpenChange,
  defaultProjectKey,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultProjectKey?: string;
}) {
  const t = useTranslations("docs.lint");
  const td = useTranslations("docs");
  const locale = useLocale();
  const apiError = useApiError();

  const [projects, setProjects] = useState<LintProjectOption[]>([]);
  const [customProjectKey, setCustomProjectKey] = useState("");
  const [tab, setTab] = useState<"audit" | "ai">("audit");
  const [manualLoading, setManualLoading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [report, setReport] = useState<ProjectDocLintResponse | null>(null);

  const [focuses, setFocuses] = useState<CustomLintFocus[]>(["conflicts", "unarchived_done"]);
  const [outputMode, setOutputMode] = useState<CustomLintOutputMode>("report_only");
  const [customNote, setCustomNote] = useState("");
  const [copied, setCopied] = useState(false);

  const preferredProjectKey = useMemo(() => {
    if (!projects.length) return "";
    const activeWithDocs = projects.find((p) => p.status === "active" && p.docCount > 0);
    return activeWithDocs?.key ?? projects[0]?.key ?? "";
  }, [projects]);

  const projectKey = customProjectKey || defaultProjectKey || preferredProjectKey;
  const loading = open && Boolean(projectKey) && (manualLoading || (report?.project.key !== projectKey && failedKey !== projectKey));

  useEffect(() => {
    if (!open) return;
    let active = true;
    api<TreeData>("/docs/tree")
      .then((res) => {
        if (!active) return;
        const counts = countSpaceDocs(res.nodes);
        const visible = filterVisibleDocProjects(res.spaces.projects, res.nodes).map((p) => ({
          id: p.id,
          key: p.key,
          name: p.name,
          status: p.status,
          docCount: counts.get(`project:${p.id}`) ?? 0,
        }));
        setProjects(visible);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !projectKey) return;
    let active = true;
    api<ProjectDocLintResponse>(`/docs/lint?project=${encodeURIComponent(projectKey)}`)
      .then((res) => {
        if (!active) return;
        setFailedKey(null);
        setReport(res);
      })
      .catch((err) => {
        if (!active) return;
        setFailedKey(projectKey);
        apiError.show(err);
      })
      .finally(() => {
        if (active) setManualLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, projectKey, refreshTick, apiError]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.key === projectKey) ?? report?.project ?? null,
    [projects, projectKey, report],
  );

  const groupedIssues = useMemo(() => {
    const groups: Record<DocLintSeverity, DocLintIssue[]> = { error: [], warn: [], info: [] };
    for (const item of report?.issues ?? []) {
      groups[item.severity].push(item);
    }
    return groups;
  }, [report]);

  const promptText = useMemo(
    () =>
      buildCustomLintPrompt({
        projectKey: selectedProject?.key ?? (projectKey || "PROJECT"),
        projectName: selectedProject?.name,
        checks: focuses,
        outputMode,
        schemaDocId: report?.schemaDocId ?? null,
        logDocId: report?.logDocId ?? null,
        customNote,
        locale,
      }),
    [selectedProject, projectKey, focuses, outputMode, report?.schemaDocId, report?.logDocId, customNote, locale],
  );

  function formatIssueDetail(issue: DocLintIssue): string {
    if (issue.rule === "missing_meta") return t("ruleDetails.missingMeta");
    if (issue.rule === "orphan_doc") return t("ruleDetails.orphanDoc");
    const p = issue.params;
    if (!p) return issue.detail;
    switch (issue.rule) {
      case "pinned_overflow":
        return p.kind === "count"
          ? t("ruleDetails.pinnedOverflowCount", { count: Number(p.count ?? 0), max: Number(p.max ?? 3) })
          : t("ruleDetails.pinnedOverflowLength", { length: Number(p.length ?? 0), max: Number(p.max ?? 4000) });
      case "duplicate_doc_no":
        return t("ruleDetails.duplicateDocNo", { docNo: String(p.docNo ?? ""), count: Number(p.count ?? 2) });
      case "superseded_ref":
        return Number(p.deleted) === 1
          ? t("ruleDetails.supersededRefDeleted", { targetId: Number(p.targetId ?? 0) })
          : t("ruleDetails.supersededRef", { targetId: Number(p.targetId ?? 0), targetTitle: String(p.targetTitle ?? "") });
      case "stale_draft":
        return t("ruleDetails.staleDraft", { days: Number(p.days ?? 0), maxDays: Number(p.maxDays ?? 14) });
      default:
        return issue.detail;
    }
  }

  function toggleFocus(key: CustomLintFocus, checked: boolean) {
    setFocuses((prev) => {
      if (checked) return prev.includes(key) ? prev : [...prev, key];
      return prev.length > 1 ? prev.filter((item) => item !== key) : prev;
    });
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(promptText);
      setCopied(true);
      toast.success(t("copied"));
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.success(t("copied"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSearch2 className="size-4 text-primary" />
            {t("title")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Label htmlFor="lint-project" className="text-xs text-muted-foreground">
              {t("projectLabel")}
            </Label>
            <Select
              value={projectKey}
              onValueChange={(val) => {
                setFailedKey(null);
                setCustomProjectKey(val);
              }}
              disabled={projects.length === 0}
            >
              <SelectTrigger id="lint-project" className="h-8 min-w-48 text-xs">
                <SelectValue placeholder={t("selectProject")} />
              </SelectTrigger>
              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.key}>
                    <span className="font-mono text-xs">{p.key}</span> · {p.name} ({p.docCount})
                    {p.status !== "active" ? ` · ${td("archivedBadge")}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
            {(["audit", "ai"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setTab(mode)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors",
                  tab === mode ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {mode === "ai" && <Sparkles className="size-3 text-agent" />}
                {t(`tabs.${mode}`)}
              </button>
            ))}
          </div>
        </div>

        {tab === "audit" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">{t("scannedDocs", { count: report?.scannedDocs ?? 0 })}</span>
                <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-medium text-destructive tabular">
                  {t("severity.error")} {report?.summary.error ?? 0}
                </span>
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-600 dark:text-amber-400 tabular">
                  {t("severity.warn")} {report?.summary.warn ?? 0}
                </span>
                <span className="rounded bg-primary/10 px-1.5 py-0.5 font-medium text-primary tabular">
                  {t("severity.info")} {report?.summary.info ?? 0}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {report?.schemaDocId && (
                  <Link
                    href={`/docs/${report.schemaDocId}`}
                    onClick={() => onOpenChange(false)}
                    className="text-primary underline-offset-2 hover:underline"
                  >
                    {t("openSchemaDoc")}
                  </Link>
                )}
                {report?.logDocId && (
                  <Link
                    href={`/docs/${report.logDocId}`}
                    onClick={() => onOpenChange(false)}
                    className="text-primary underline-offset-2 hover:underline"
                  >
                    {t("openLogDoc")}
                  </Link>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={loading || !projectKey}
                  onClick={() => {
                    setFailedKey(null);
                    setManualLoading(true);
                    setRefreshTick((n) => n + 1);
                  }}
                >
                  <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
                </Button>
              </div>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                {t("loading")}
              </div>
            ) : !report || report.summary.totalIssues === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed py-8 text-center">
                <ShieldCheck className="mb-2 size-7 text-emerald-500" />
                <p className="text-sm font-medium">{t("emptyTitle")}</p>
                <p className="mt-1 max-w-md text-xs text-muted-foreground">{t("emptyBody")}</p>
              </div>
            ) : (
              <div className="space-y-3">
                {(["error", "warn", "info"] as const).map((sev) => {
                  const list = groupedIssues[sev];
                  if (!list.length) return null;
                  const SevIcon = sev === "error" ? AlertCircle : sev === "warn" ? AlertTriangle : Info;
                  return (
                    <div key={sev} className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        <SevIcon
                          className={cn(
                            "size-3.5",
                            sev === "error"
                              ? "text-destructive"
                              : sev === "warn"
                                ? "text-amber-600 dark:text-amber-400"
                                : "text-primary",
                          )}
                        />
                        {t(`severity.${sev}`)} ({list.length})
                      </div>
                      <ul className="divide-y rounded-lg border bg-card">
                        {list.map((issue, idx) => (
                          <li key={`${issue.rule}-${issue.docId}-${issue.relatedDocId ?? 0}-${idx}`} className="px-3 py-2.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                                  {t(`rules.${issue.rule}`)}
                                </span>
                                <DocNoBadge docNo={issue.docNo} />
                                <Link
                                  href={`/docs/${issue.docId}`}
                                  onClick={() => onOpenChange(false)}
                                  className="truncate font-medium text-foreground hover:text-primary hover:underline"
                                >
                                  {issue.docTitle}
                                </Link>
                              </div>
                              <Link
                                href={`/docs/${issue.docId}`}
                                onClick={() => onOpenChange(false)}
                                className="shrink-0 text-[11px] text-primary hover:underline"
                              >
                                {t("openDoc")}
                              </Link>
                            </div>
                            <p className="mt-1 text-muted-foreground">{formatIssueDetail(issue)}</p>
                            {issue.relatedDocId && (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                {t("relatedDoc")}:{" "}
                                <Link
                                  href={`/docs/${issue.relatedDocId}`}
                                  onClick={() => onOpenChange(false)}
                                  className="text-primary hover:underline"
                                >
                                  #{issue.relatedDocId} {issue.relatedDocTitle ?? ""}
                                </Link>
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="text-xs font-medium">{t("aiFocusLabel")}</Label>
              <div className="grid gap-2">
                {FOCUS_OPTIONS.map((key) => {
                  const checked = focuses.includes(key);
                  return (
                    <div key={key} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                      <span className="text-xs">{t(`focuses.${key}`)}</span>
                      <Switch checked={checked} onCheckedChange={(v) => toggleFocus(key, v)} />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-medium">{t("outputModeLabel")}</Label>
              <div className="grid gap-1.5 sm:grid-cols-3">
                {OUTPUT_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setOutputMode(m)}
                    className={cn(
                      "rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                      outputMode === m
                        ? "border-agent bg-agent/10 font-medium text-foreground"
                        : "bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t(`outputModes.${m}`)}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">{t("outputSafetyHint")}</p>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="lint-custom-note" className="text-xs font-medium">
                {t("customNoteLabel")}
              </Label>
              <Input
                id="lint-custom-note"
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder={t("customNotePlaceholder")}
                className="h-8 text-xs"
              />
            </div>

            <div className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="lint-prompt-preview" className="text-xs font-medium">
                  {t("promptPreview")}
                </Label>
                <Button type="button" size="sm" variant="default" className="h-7 gap-1.5 text-xs" onClick={() => void copyPrompt()}>
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  {t("copyPrompt")}
                </Button>
              </div>
              <Textarea id="lint-prompt-preview" value={promptText} readOnly rows={8} className="font-mono text-xs" />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
