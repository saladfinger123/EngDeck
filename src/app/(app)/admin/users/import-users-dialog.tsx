"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ImportResult } from "@/server/services/user-import";
import { cn } from "@/lib/utils";

type FileErrorCode = "invalid_file" | "missing_columns" | "too_many_rows" | "too_large";

export function ImportUsersButton() {
  const t = useTranslations("userImport");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Upload />
        {t("button")}
      </Button>
      {open && <ImportUsersDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function ImportUsersDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("userImport");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const tu = useTranslations("users");
  const locale = useLocale();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const dropzoneRef = useRef<HTMLButtonElement>(null);
  const pwRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [defaultPassword, setDefaultPassword] = useState("");
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [pending, setPending] = useState<"check" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pwTouched, setPwTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  function closeDialog() {
    setPwTouched(false);
    setSubmitted(false);
    setError(null);
    onClose();
  }

  async function send(dryRun: boolean) {
    if (!file) return null;
    const form = new FormData();
    form.set("file", file);
    form.set("dryRun", String(dryRun));
    if (defaultPassword) form.set("defaultPassword", defaultPassword);
    const res = await fetch("/api/v1/users/import", { method: "POST", body: form, credentials: "same-origin" });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const code = json?.error?.details?.code as FileErrorCode | undefined;
      throw new Error(code && t.has(`fileErrors.${code}`) ? t(`fileErrors.${code}`) : te("generic"));
    }
    return json.data as ImportResult;
  }

  async function check() {
    setSubmitted(true);
    if (!file) {
      setError(t("drop"));
      dropzoneRef.current?.focus();
      return;
    }
    if (passwordTooShort) {
      pwRef.current?.focus();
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

  const passwordTooShort = defaultPassword.length > 0 && defaultPassword.length < 6;
  const showPwError = (pwTouched || submitted) && passwordTooShort;

  return (
    <Dialog open onOpenChange={(o) => !o && closeDialog()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 md:grid-cols-[1fr_16rem]">
          <button
            ref={dropzoneRef}
            id="imp-file"
            type="button"
            aria-describedby={error && !file ? "imp-error" : undefined}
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
              <a href={`/api/v1/users/import-template?locale=${locale}`} download>
                <Download />
                {t("template")}
              </a>
            </Button>
            <div className="grid gap-1.5">
              <Label htmlFor="imp-pw">{t("defaultPassword")}</Label>
              <Input
                ref={pwRef}
                id="imp-pw"
                type="text"
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="none"
                value={defaultPassword}
                aria-invalid={showPwError ? true : false}
                aria-describedby={showPwError ? "imp-pw-error imp-pw-hint" : "imp-pw-hint"}
                onBlur={() => setPwTouched(true)}
                onChange={(e) => {
                  setDefaultPassword(e.target.value);
                  setPreview(null);
                }}
              />
              {showPwError && (
                <p id="imp-pw-error" className="text-xs text-destructive">
                  {t("errors.password_short")}
                </p>
              )}
              <p id="imp-pw-hint" className="text-xs text-muted-foreground">{t("defaultPasswordHint")}</p>
            </div>
          </div>
        </div>

        <div
          id="imp-error"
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
                    <TableHead className="w-14 pl-3">{t("columns.row")}</TableHead>
                    <TableHead>{t("columns.user")}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t("columns.department")}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t("columns.role")}</TableHead>
                    <TableHead className="pr-3">{t("columns.result")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.rows.map((r) => (
                    <TableRow key={r.row}>
                      <TableCell className="pl-3 font-mono text-xs text-muted-foreground">{r.row}</TableCell>
                      <TableCell>
                        <p className="font-medium">{r.displayName || "—"}</p>
                        <p className="text-xs text-muted-foreground">@{r.username || "—"}</p>
                      </TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground sm:table-cell">{r.department ?? "—"}</TableCell>
                      <TableCell className="hidden text-sm sm:table-cell">{tu(`roles.${r.role}`)}</TableCell>
                      <TableCell className="pr-3">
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
              {pending === "import" && <Loader2 className="animate-spin" />}
              {pending === "import" ? t("importing") : t("importN", { count: preview.valid })}
            </Button>
          ) : (
            <Button onClick={check} disabled={pending !== null}>
              {pending === "check" && <Loader2 className="animate-spin" />}
              {pending === "check" ? t("validating") : t("validate")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
