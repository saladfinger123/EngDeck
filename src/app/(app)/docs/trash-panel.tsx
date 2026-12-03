"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Archive, Building2, FolderKanban, Library, Loader2, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RelativeTime } from "@/components/date-label";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { DocDisciplineBadge, DocNoBadge, DocTypeBadge } from "@/components/docs/doc-badges";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import type { DeletedDocItem } from "@/server/services/docs";

export function TrashPanel({ headerActions }: { headerActions?: React.ReactNode }) {
  const t = useTranslations("docs");
  const tt = useTranslations("docs.trash");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();

  const [items, setItems] = useState<DeletedDocItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [restoringId, setRestoringId] = useState<number | null>(null);

  const loadTrash = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api<DeletedDocItem[]>("/docs/trash?limit=100");
      setItems(list);
    } catch (err) {
      apiError.show(err);
    } finally {
      setLoading(false);
    }
  }, [apiError]);

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    api<DeletedDocItem[]>("/docs/trash?limit=100", { signal: ctrl.signal })
      .then((list) => {
        if (active) {
          setItems(list);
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
  }, [apiError]);

  async function handleRestore(item: DeletedDocItem) {
    if (restoringId !== null || !item.canRestore) return;
    setRestoringId(item.id);
    try {
      const res = await api<{ restored: number; id: number; title: string; reparented: boolean }>(
        `/docs/${item.id}/restore`,
        { method: "POST" },
      );
      toast.success(
        res.reparented
          ? tt("restoredReparented", { title: res.title, count: res.restored })
          : tt("restored", { title: res.title, count: res.restored }),
      );
      await loadTrash();
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={t("views.trash")}
        description={tt("subtitle")}
        actions={
          <>
            {headerActions}
            <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void loadTrash()}>
              <RefreshCw className={cn(loading && "animate-spin")} />
              {tc("refresh")}
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="flex items-center justify-center rounded-xl border bg-card py-16 text-sm text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin" />
          {tc("loading")}
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={Trash2} title={tt("emptyTitle")} description={tt("emptyBody")} />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {items.map((item) => {
            const spaceLabel =
              item.scope === "project" && item.project
                ? `${item.project.key} · ${item.project.name}`
                : item.scope === "department" && item.department
                  ? item.department.name
                  : t("orgSpace");
            return (
              <li key={item.id} className="flex flex-col justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <DocNoBadge docNo={item.docNo} />
                    <span className="truncate font-medium text-foreground">{item.title}</span>
                    <DocTypeBadge docType={item.docType} />
                    <DocDisciplineBadge discipline={item.discipline} />
                    {item.projectArchived && (
                      <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        <Archive className="size-3" />
                        {t("archivedBadge")}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      {item.scope === "project" ? (
                        <FolderKanban className="size-3" />
                      ) : item.scope === "department" ? (
                        <Building2 className="size-3" />
                      ) : (
                        <Library className="size-3" />
                      )}
                      {spaceLabel}
                    </span>
                    {item.deletedAt && (
                      <span>
                        {tt("deletedAt")} <RelativeTime date={item.deletedAt} />
                      </span>
                    )}
                    {item.updatedBy && <span>· {item.updatedBy.displayName}</span>}
                    {item.parentId != null && !item.parentExists && (
                      <span className="text-amber-600 dark:text-amber-400">· {tt("willReparentHint")}</span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!item.canRestore || restoringId !== null}
                    title={item.projectArchived ? tt("archivedBlocked") : tt("restore")}
                    onClick={() => void handleRestore(item)}
                  >
                    {restoringId === item.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="size-3.5" />
                    )}
                    {tt("restore")}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
