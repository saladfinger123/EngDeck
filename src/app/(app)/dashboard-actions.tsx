"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, ClipboardList, Copy, Download, FolderPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAppData } from "@/components/app-data";
import { ProjectFormDialog } from "@/components/project-form-dialog";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import type { ChaseListResult } from "@/server/services/external-parties";

const ALL = "__all__";

export function DashboardActions() {
  const t = useTranslations();
  const tc = useTranslations("common");
  const td = useTranslations("dashboard.chaseList");
  const appLocale = useLocale();
  const { projects } = useAppData();
  const apiError = useApiError();

  const [open, setOpen] = useState(false);
  const [chaseLocale, setChaseLocale] = useState<"zh-CN" | "en">(appLocale === "zh-CN" ? "zh-CN" : "en");
  const [projectRef, setProjectRef] = useState<string>(ALL);
  const [minDays, setMinDays] = useState("0");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ChaseListResult | null>(null);
  const [copied, setCopied] = useState(false);

  const buildQuery = useCallback((loc: "zh-CN" | "en", proj: string, daysStr: string) => {
    const qs = new URLSearchParams({ locale: loc });
    if (proj !== ALL) qs.set("projectRef", proj);
    const days = Number(daysStr);
    if (Number.isFinite(days) && days > 0) qs.set("minWaitingDays", String(Math.floor(days)));
    return qs.toString();
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const ctrl = new AbortController();
    api<ChaseListResult>(`/external-parties/chase-list?${buildQuery(chaseLocale, projectRef, minDays)}`, {
      signal: ctrl.signal,
    })
      .then((data) => {
        if (active) {
          setResult(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active && !ctrl.signal.aborted) {
          apiError.show(err);
          setLoading(false);
        }
      });
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [open, chaseLocale, projectRef, minDays, buildQuery, apiError]);

  async function copyMarkdown() {
    if (!result?.markdown) return;
    try {
      await navigator.clipboard.writeText(result.markdown);
      setCopied(true);
      toast.success(td("copiedToast"));
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(tc("copyFailed"));
    }
  }

  function downloadMarkdown() {
    if (!result?.markdown) return;
    const blob = new Blob([result.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `external-chase-list-${result.today}-${result.locale}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={() => { setLoading(true); setOpen(true); }}>
        <ClipboardList />
        {td("button")}
      </Button>
      <ProjectFormDialog
        trigger={
          <Button variant="outline">
            <FolderPlus />
            {t("dashboard.createProject")}
          </Button>
        }
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{td("title")}</DialogTitle>
            <DialogDescription>{td("description")}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1">
              <Label className="text-xs">{td("language")}</Label>
              <Select value={chaseLocale} onValueChange={(v) => { setLoading(true); setChaseLocale(v === "zh-CN" ? "zh-CN" : "en"); }}>
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="zh-CN">中文 (zh-CN)</SelectItem>
                  <SelectItem value="en">English (en)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1">
              <Label className="text-xs">{td("project")}</Label>
              <Select value={projectRef} onValueChange={(v) => { setLoading(true); setProjectRef(v); }}>
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{td("allProjects")}</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.key}>
                      {p.key} · {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="chase-min-days" className="text-xs">{td("minWaitingDays")}</Label>
              <Input
                id="chase-min-days"
                type="number"
                min={0}
                max={3650}
                value={minDays}
                onChange={(e) => { setLoading(true); setMinDays(e.target.value); }}
                className="h-8 text-xs"
              />
            </div>
          </div>

          {result && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="specimen-plate text-foreground tabular">
                {td("totalItems", { count: result.totalTasks })}
              </span>
              {result.slaSummary.escalate > 0 && (
                <span className="specimen-plate text-destructive tabular">
                  {t("dashboard.slaEscalateCount", { count: result.slaSummary.escalate })}
                </span>
              )}
              {result.slaSummary.warn > 0 && (
                <span className="specimen-plate text-warning tabular">
                  {t("dashboard.slaWarnCount", { count: result.slaSummary.warn })}
                </span>
              )}
              <span className="specimen-plate text-muted-foreground tabular">
                {td("normalCount", { count: result.slaSummary.normal })}
              </span>
            </div>
          )}

          <div className="relative min-h-48 rounded-lg border bg-muted/30 p-3">
            {loading && (
              <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
                <Loader2 className="mr-2 size-4 animate-spin" />
                {tc("loading")}
              </div>
            )}
            {!loading && result && (
              <pre className={cn("max-h-80 overflow-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-foreground")}>
                {result.markdown}
              </pre>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {tc("close")}
            </Button>
            <Button type="button" variant="outline" disabled={!result || loading} onClick={downloadMarkdown}>
              <Download className="size-4" />
              {td("download")}
            </Button>
            <Button type="button" disabled={!result || loading} onClick={() => void copyMarkdown()}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? tc("copied") : td("copy")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
