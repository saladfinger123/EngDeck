"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { Download, File, FileArchive, FileImage, FileSpreadsheet, FileText, Loader2, Paperclip, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { RelativeTime } from "@/components/date-label";
import type { AttachmentDTO } from "@/server/services/attachments";
import { ApiClientError, api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

function iconFor(mime: string | null, name: string) {
  if (mime?.startsWith("image/")) return FileImage;
  if (/sheet|excel|csv/.test(mime ?? "") || /\.(xlsx?|csv)$/i.test(name)) return FileSpreadsheet;
  if (/zip|compressed|tar|rar|7z/.test(mime ?? "") || /\.(zip|rar|7z|tar|gz)$/i.test(name)) return FileArchive;
  if (mime?.startsWith("text/") || /pdf|word|document|rfc822|outlook/.test(mime ?? "") || /\.(pdf|docx?|eml|msg|dwg|dxf)$/i.test(name)) return FileText;
  return File;
}

export function DocAttachments({ docId, editable }: { docId: number; editable: boolean }) {
  const t = useTranslations("docs.attachments");
  const ta = useTranslations("attachments");
  const format = useFormatter();
  const router = useRouter();
  const apiError = useApiError();
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<AttachmentDTO[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const reload = () => {
    setFailed(false);
    setReloadKey((k) => k + 1);
  };

  useEffect(() => {
    const ctrl = new AbortController();
    api<AttachmentDTO[]>(`/docs/${docId}/attachments`, { signal: ctrl.signal })
      .then(setItems)
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [docId, reloadKey]);

  async function upload(files: FileList | File[]) {
    const list = [...files];
    if (!list.length || !editable) return;
    setUploading(list.length);
    let ok = 0;
    for (const file of list) {
      const form = new FormData();
      form.set("file", file);
      try {
        const res = await fetch(`/api/v1/docs/${docId}/attachments`, { method: "POST", body: form, credentials: "same-origin" });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          if (json?.error?.details?.code === "too_large") toast.error(ta("tooLarge", { name: file.name }));
          else apiError.show(new ApiClientError(res.status, json?.error?.code ?? "internal", json?.error?.message ?? ""));
          continue;
        }
        ok++;
      } catch (err) {
        apiError.show(err);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (ok) {
      toast.success(ta("uploaded", { count: ok }));
      reload();
      router.refresh();
    }
  }

  async function remove(a: AttachmentDTO) {
    if (!window.confirm(ta("deleteConfirm", { name: a.filename }))) return;
    try {
      await api(`/attachments/${a.id}`, { method: "DELETE" });
      setItems((xs) => xs?.filter((x) => x.id !== a.id) ?? null);
      toast.success(ta("deleted"));
      router.refresh();
    } catch (err) {
      apiError.show(err);
    }
  }

  const size = (n: number) =>
    n < 1024 ? `${n} B` : n < 1048576 ? `${format.number(n / 1024, { maximumFractionDigits: 0 })} KB` : `${format.number(n / 1048576, { maximumFractionDigits: 1 })} MB`;

  return (
    <section
      className={cn("relative mt-8 rounded-xl border bg-card transition-colors", dragging && "border-primary bg-primary/5")}
      onDragOver={(e) => {
        if (!editable || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!editable) return;
        e.preventDefault();
        setDragging(false);
        void upload(e.dataTransfer.files);
      }}
    >
      <div className={cn("flex items-center justify-between gap-2 px-4 py-2.5", (items === null || failed || items.length > 0) && "border-b")}>
        <div className="min-w-0">
          <h2 className="flex items-center gap-1.5 text-sm font-medium">
            <Paperclip className="size-3.5 text-muted-foreground" />
            {t("title")}
            {!!items?.length && <span className="text-xs font-normal text-muted-foreground tabular">{items.length}</span>}
          </h2>
          <p className="text-xs text-muted-foreground">
            {items !== null && !failed && items.length === 0 ? `${t("empty")} · ${t("hint")}` : t("hint")}
          </p>
        </div>
        {editable && (
          <>
            <Button variant="outline" size="sm" className="h-7 shrink-0" onClick={() => inputRef.current?.click()} disabled={uploading > 0}>
              {uploading > 0 ? <Loader2 className="animate-spin" /> : <Upload />}
              {uploading > 0 ? ta("uploading") : ta("upload")}
            </Button>
            <input
              ref={inputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void upload(e.target.files);
                e.target.value = "";
              }}
            />
          </>
        )}
      </div>
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl text-sm font-medium text-primary">
          {ta("dropHint")}
        </div>
      )}
      <div className={cn(dragging && "opacity-30")}>
        {items === null && !failed ? (
          <div className="space-y-2 p-3">
            <Skeleton className="h-9 w-full" />
          </div>
        ) : failed ? (
          <button type="button" onClick={reload} className="w-full px-4 py-4 text-center text-sm text-muted-foreground hover:text-foreground">
            {ta("loadFailed")}
          </button>
        ) : items!.length === 0 ? null : (
          <ul className="divide-y">
            {items!.map((a) => {
              const Icon = iconFor(a.mimeType, a.filename);
              return (
                <li key={a.id} className="group flex items-center gap-2.5 px-3 py-2">
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <a href={a.url} target="_blank" rel="noreferrer" className="block truncate text-sm hover:underline" title={a.filename}>
                      {a.filename}
                    </a>
                    <p className="truncate text-xs text-muted-foreground">
                      {size(a.size)} · {a.uploader?.displayName ?? "—"} · <RelativeTime date={a.createdAt} />
                    </p>
                  </div>
                  <Button variant="ghost" size="icon-sm" asChild className="opacity-60 group-hover:opacity-100">
                    <a href={`${a.url}?download=1`} aria-label={ta("download")}>
                      <Download />
                    </a>
                  </Button>
                  {a.canDelete && editable && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground opacity-60 group-hover:opacity-100 hover:text-destructive"
                      onClick={() => remove(a)}
                      aria-label={ta("deleteConfirm", { name: a.filename })}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
