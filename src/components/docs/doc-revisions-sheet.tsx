"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { Bot, Eye, History, Loader2, RotateCcw } from "lucide-react";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { RichTextView, type JSONContent } from "@/components/rich-text/viewer";
import { UserAvatar } from "@/components/user-avatar";
import type { DocRevisionSummary } from "@/server/services/docs";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";

type RevisionDetail = {
  id: number;
  versionNo: number;
  title: string;
  content: JSONContent | null;
  contentText: string | null;
  revision: string | null;
  changeNote: string | null;
  createdAt: string;
};

export function DocRevisionsSheet({
  docId,
  canEdit,
  open,
  onOpenChange,
}: {
  docId: number;
  canEdit: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("docs.revisions");
  const tc = useTranslations("common");
  const format = useFormatter();
  const router = useRouter();
  const apiError = useApiError();
  const [items, setItems] = useState<DocRevisionSummary[] | null>(null);
  const [preview, setPreview] = useState<RevisionDetail | null>(null);
  const [loadingPreview, setLoadingPreview] = useState<number | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<DocRevisionSummary | null>(null);
  const [restoring, setRestoring] = useState(false);

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) setPreview(null);
    onOpenChange(nextOpen);
  }

  useEffect(() => {
    if (!open) return;
    let active = true;
    api<DocRevisionSummary[]>(`/docs/${docId}/revisions`)
      .then((res) => {
        if (active) setItems(res);
      })
      .catch((err) => {
        if (active) apiError.show(err);
      });
    return () => {
      active = false;
    };
  }, [docId, open, apiError]);

  async function loadPreview(revId: number) {
    if (preview?.id === revId) {
      setPreview(null);
      return;
    }
    setLoadingPreview(revId);
    try {
      const detail = await api<RevisionDetail>(`/docs/${docId}/revisions/${revId}`);
      setPreview(detail);
    } catch (err) {
      apiError.show(err);
    } finally {
      setLoadingPreview(null);
    }
  }

  async function restore() {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      await api(`/docs/${docId}/revisions/${restoreTarget.id}/restore`, { method: "POST" });
      toast.success(t("restored", { version: restoreTarget.versionNo }));
      setRestoreTarget(null);
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setRestoring(false);
    }
  }

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent side="right" className="flex w-full flex-col sm:max-w-lg">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <History className="size-4 text-primary" />
              {t("title")}
            </SheetTitle>
            <SheetDescription>{t("description")}</SheetDescription>
          </SheetHeader>
          <ScrollArea className="mt-4 min-h-0 flex-1 pr-3">
            {items === null ? (
              <div className="flex justify-center py-10">
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              </div>
            ) : items.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">{t("empty")}</p>
            ) : (
              <ol className="space-y-3 pb-6">
                {items.map((rev) => (
                  <li key={rev.id} className="rounded-lg border bg-card p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold">v{rev.versionNo}</span>
                        {rev.revision && (
                          <span className="rounded border px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{rev.revision}</span>
                        )}
                        {rev.viaAgent && (
                          <span className="inline-flex items-center gap-1 rounded border border-agent/30 bg-agent/10 px-1.5 py-0.5 text-[10px] font-medium text-agent">
                            <Bot className="size-3" />
                            {tc("agent")}
                          </span>
                        )}
                      </div>
                      <time className="text-xs text-muted-foreground tabular">
                        {format.dateTime(new Date(rev.createdAt), { dateStyle: "medium", timeStyle: "short" })}
                      </time>
                    </div>
                    <p className="mt-1.5 truncate text-sm font-medium">{rev.title}</p>
                    {rev.changeNote && <p className="mt-0.5 text-xs text-muted-foreground">{rev.changeNote}</p>}
                    {rev.excerpt && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground/85">{rev.excerpt}</p>}
                    <div className="mt-2.5 flex items-center justify-between gap-2 border-t pt-2">
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        {rev.author && <UserAvatar user={rev.author} size="xs" />}
                        {rev.author?.displayName ?? "—"}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="xs" onClick={() => void loadPreview(rev.id)} disabled={loadingPreview === rev.id}>
                          {loadingPreview === rev.id ? <Loader2 className="animate-spin" /> : <Eye />}
                          {preview?.id === rev.id ? t("hidePreview") : t("preview")}
                        </Button>
                        {canEdit && (
                          <Button variant="outline" size="xs" onClick={() => setRestoreTarget(rev)}>
                            <RotateCcw />
                            {t("restore")}
                          </Button>
                        )}
                      </div>
                    </div>
                    {preview?.id === rev.id && (
                      <div className="mt-3 max-h-72 overflow-y-auto rounded-md border bg-muted/30 p-3">
                        <RichTextView content={preview.content ?? preview.contentText ?? ""} />
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </ScrollArea>
        </SheetContent>
      </Sheet>

      <AlertDialog open={restoreTarget !== null} onOpenChange={(o) => !o && setRestoreTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("restoreTitle", { version: restoreTarget?.versionNo ?? 0 })}</AlertDialogTitle>
            <AlertDialogDescription>{t("restoreBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={restoring}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void restore()} disabled={restoring}>
              {restoring && <Loader2 className="animate-spin" />}
              {t("restoreConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
