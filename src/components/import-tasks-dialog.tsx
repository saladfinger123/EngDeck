"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, CalendarX2, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAppData } from "@/components/app-data";
import { StatusIcon } from "@/components/task-badges";
import { UserPicker } from "@/components/user-picker";
import { ParentTaskPicker } from "@/components/tasks/parent-task-picker";
import { api, ApiClientError } from "@/lib/api-client";
import { metaLabel } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import type { TaskImportResult } from "@/server/services/task-excel";

type FileErrorCode = "invalid_file" | "missing_columns" | "too_many_rows" | "too_large";

export function ImportTasksDialog({ projectKey, onClose }: { projectKey: string; onClose: () => void }) {
  const t = useTranslations("tasks.import");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const dropzoneRef = useRef<HTMLButtonElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<TaskImportResult | null>(null);
  const [pending, setPending] = useState<"check" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  function closeDialog() {
    setError(null);
    onClose();
  }

  async function send(dryRun: boolean) {
    if (!file) return null;
    const form = new FormData();
    form.set("file", file);
    form.set("project", projectKey);
    form.set("dryRun", String(dryRun));
    const res = await fetch("/api/v1/tasks/import", { method: "POST", body: form, credentials: "same-origin" });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const code = json?.error?.details?.code as FileErrorCode | undefined;
      if (code && t.has(`fileErrors.${code}`)) throw new Error(t(`fileErrors.${code}`));
      if (res.status === 403) throw new Error(te("forbidden"));
      if (res.status === 409) throw new Error(te("conflict"));
      throw new Error(te("generic"));
    }
    return json.data as TaskImportResult;
  }

  async function check() {
    if (!file) {
      setError(t("drop"));
      dropzoneRef.current?.focus();
      return;
    }
    setPending("check");
    setError(null);
    try {
      setPreview(await send(true));
    } catch (err) {
      setPreview(null);
      setError((err as Error).message);
    } finally {
      setPending(null);
    }
  }

  async function runImport() {
    setPending("import");
    setError(null);
    try {
      const res = await send(false);
      toast.success(t("done", { count: res?.created ?? 0 }));
      closeDialog();
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(null);
    }
  }

  function pick(f: File | null | undefined) {
    if (!f) return;
    setFile(f);
    setPreview(null);
    setError(null);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && closeDialog()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 md:grid-cols-[1fr_14rem]">
          <button
            ref={dropzoneRef}
            id="imp-tasks-file"
            type="button"
            aria-describedby={error && !file ? "imp-tasks-error" : undefined}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              pick(e.dataTransfer.files[0]);
            }}
            className={cn(
              "flex min-h-32 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-center text-sm transition-colors",
              dragging ? "border-primary bg-primary/5" : "hover:border-primary/50 hover:bg-muted/40",
            )}
          >
            <FileSpreadsheet className={cn("size-8", file ? "text-success" : "text-muted-foreground")} />
            {file ? (
              <>
                <span className="font-medium break-all">{file.name}</span>
                <span className="text-xs text-muted-foreground">{t("change")}</span>
              </>
            ) : (
              <span className="text-muted-foreground">{t("drop")}</span>
            )}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <div className="grid content-start gap-3">
            <Button variant="outline" asChild>
              <a href={`/api/v1/tasks/import?locale=${locale}`} download>
                <Download className="size-4" />
                {t("template")}
              </a>
            </Button>
          </div>
        </div>

        <div
          id="imp-tasks-error"
          role="alert"
          className={
            error
              ? "flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
              : "sr-only"
          }
        >
          {error ? (
            <>
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </>
          ) : null}
        </div>

        {preview && (
          <div className="space-y-2">
            <p className="text-sm">
              {t("summary", { total: preview.total, valid: preview.valid, invalid: preview.invalid })}
              {preview.invalid > 0 && preview.valid > 0 && <span className="text-muted-foreground"> · {t("invalidRowsSkipped")}</span>}
            </p>
            <div className="max-h-72 overflow-auto rounded-lg border">
              <Table>
                <TableHeader className="sticky top-0 bg-card">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-14 ps-3">{t("columns.row")}</TableHead>
                    <TableHead>{t("columns.title")}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t("columns.status")}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t("columns.assignee")}</TableHead>
                    <TableHead className="hidden md:table-cell">{t("columns.dueDate")}</TableHead>
                    <TableHead className="pe-3">{t("columns.result")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.rows.map((r) => (
                    <TableRow key={r.row}>
                      <TableCell className="ps-3 font-mono text-xs text-muted-foreground">{r.row}</TableCell>
                      <TableCell className="max-w-xs truncate font-medium">{r.title || "—"}</TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground sm:table-cell">{r.status ?? "—"}</TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground sm:table-cell">{r.assignee ?? "—"}</TableCell>
                      <TableCell className="hidden font-mono text-xs text-muted-foreground md:table-cell">{r.dueDate ?? "—"}</TableCell>
                      <TableCell className="pe-3">
                        {r.errors.length ? (
                          <ul className="space-y-0.5 text-xs text-destructive">
                            {r.errors.map((e) => (
                              <li key={e} className="flex items-center gap-1">
                                <AlertCircle className="size-3 shrink-0" />
                                {t(`errors.${e}`)}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-success">
                            <CheckCircle2 className="size-3" />
                            {t("ok")}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {preview.valid === 0 && <p className="text-sm text-muted-foreground">{t("nothingValid")}</p>}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={closeDialog}>
            {tc("cancel")}
          </Button>
          {preview && preview.valid > 0 ? (
            <Button onClick={runImport} disabled={pending !== null}>
              {pending === "import" ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              {pending === "import" ? t("importing") : t("importN", { count: preview.valid })}
            </Button>
          ) : (
            <Button onClick={check} disabled={pending !== null}>
              {pending === "check" && <Loader2 className="size-4 animate-spin" />}
              {pending === "check" ? t("validating") : t("validate")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TaskBulkBar({
  selectedIds,
  projectKey,
  onClear,
  onDone,
}: {
  selectedIds: number[];
  projectKey?: string;
  onClear: () => void;
  onDone: () => void;
}) {
  const t = useTranslations();
  const tb = useTranslations("tasks.bulk");
  const { meta, users } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const [pending, setPending] = useState(false);
  const [followUpDate, setFollowUpDate] = useState("");
  const openStatuses = meta.statuses.filter((s) => s.category !== "done" && s.category !== "cancelled");

  async function runBulk(patch: Record<string, unknown>) {
    if (!selectedIds.length || pending) return;
    setPending(true);
    try {
      const res = await api<{ updated: number }>("/tasks/bulk", {
        method: "POST",
        body: { taskIds: selectedIds, ...patch },
      });
      toast.success(tb("updated", { count: res.updated }));
      onDone();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "bad_request" && err.message) {
        toast.error(err.message);
      } else {
        apiError.show(err);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      role="region"
      aria-label={tb("selected", { count: selectedIds.length })}
      className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-card px-3 py-2 shadow-sm"
    >
      <span className="me-1 text-sm font-medium tabular">{tb("selected", { count: selectedIds.length })}</span>
      <Select
        value=""
        disabled={pending}
        onValueChange={(v) => {
          if (v) void runBulk({ statusId: Number(v) });
        }}
      >
        <SelectTrigger size="sm" className="h-8 w-auto min-w-32">
          <SelectValue placeholder={tb("status")} />
        </SelectTrigger>
        <SelectContent>
          {openStatuses.map((s) => (
            <SelectItem key={s.id} value={String(s.id)}>
              <StatusIcon status={s} />
              {metaLabel(t, "status", s)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="w-44">
        <UserPicker
          users={users}
          value={undefined}
          placeholder={tb("assignee")}
          disabled={pending}
          onChange={(id) => void runBulk({ assigneeId: id })}
          className="h-8"
        />
      </div>
      <div className="flex items-center gap-1.5">
        <Input
          type="date"
          aria-label={tb("followUpDate")}
          value={followUpDate}
          disabled={pending}
          onChange={(e) => setFollowUpDate(e.target.value)}
          className="h-8 w-36"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8"
          disabled={!followUpDate || pending}
          onClick={() => void runBulk({ nextFollowUpDate: followUpDate })}
        >
          {tb("applyDate")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1"
          disabled={pending}
          onClick={() => void runBulk({ nextFollowUpDate: null })}
        >
          <CalendarX2 className="size-3.5" />
          {tb("clearDate")}
        </Button>
      </div>
      {projectKey && (
        <div className="flex items-center gap-1.5">
          <div className="w-44">
            <ParentTaskPicker
              projectKeyOrId={projectKey}
              value={null}
              allowClear={false}
              disabled={pending}
              triggerLabel={tb("setParent")}
              onChange={(parent) => { if (parent) void runBulk({ parentId: parent.id }); }}
              className="h-8"
            />
          </div>
          <Button type="button" variant="outline" size="sm" className="h-8" disabled={pending} onClick={() => void runBulk({ parentId: null })}>
            {tb("promote")}
          </Button>
        </div>
      )}
      <Button type="button" variant="ghost" size="sm" className="ms-auto h-8 gap-1 text-muted-foreground" disabled={pending} onClick={onClear}>
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <X className="size-3.5" />}
        {tb("clearSelection")}
      </Button>
    </div>
  );
}
