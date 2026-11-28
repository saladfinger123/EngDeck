"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { BookMarked, FilePlus2, FileText, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CreateDocDialog } from "@/components/docs/create-doc-dialog";
import { DistillTaskDocDialog } from "@/components/docs/distill-task-doc-dialog";
import type { DocListItem } from "@/server/services/docs";
import type { LinkedDoc } from "@/server/services/task-docs";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";

export function LinkedDocs({
  taskKey,
  taskTitle,
  projectId,
  docs,
  editable,
}: {
  taskKey: string;
  taskTitle: string;
  projectId: number;
  docs: LinkedDoc[];
  editable: boolean;
}) {
  const t = useTranslations("tasks.detail");
  const td = useTranslations("docs.distill");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [distilling, setDistilling] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<DocListItem[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const id = window.setTimeout(() => {
      api<DocListItem[]>(`/docs?limit=8${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`, { signal: ctrl.signal })
        .then(setResults)
        .catch(() => undefined);
    }, 150);
    return () => {
      window.clearTimeout(id);
      ctrl.abort();
    };
  }, [open, q]);

  async function link(docId: number) {
    setOpen(false);
    setBusy(docId);
    try {
      await api(`/tasks/${taskKey}/docs`, { body: { docId } });
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setBusy(null);
    }
  }

  async function unlink(docId: number) {
    setBusy(docId);
    try {
      await api(`/tasks/${taskKey}/docs/${docId}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setBusy(null);
    }
  }

  const linked = new Set(docs.map((d) => d.id));

  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-center justify-between border-b px-4 py-2.5">
        <h2 className="text-sm font-medium">{t("linkedDocs")}</h2>
        {editable && (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => setDistilling(true)}
              title={td("button")}
            >
              <BookMarked className="size-3.5" />
              {td("buttonShort")}
            </Button>
            <Popover
              open={open}
              onOpenChange={(o) => {
                setOpen(o);
                if (!o) setQ("");
              }}
            >
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon-xs" aria-label={t("linkDoc")} title={t("linkDoc")}>
                  {busy && !linked.has(busy) ? <Loader2 className="animate-spin" /> : <Plus />}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 p-0" align="end">
                <Command shouldFilter={false}>
                  <CommandInput value={q} onValueChange={setQ} placeholder={t("searchDocs")} />
                  <CommandList>
                    {results === null ? (
                      <div className="flex justify-center py-6">
                        <Loader2 className="size-4 animate-spin text-muted-foreground" />
                      </div>
                    ) : (
                      <CommandEmpty>{tc("noResults")}</CommandEmpty>
                    )}
                    {results && results.length > 0 && (
                      <CommandGroup>
                        {results.map((d) => (
                          <CommandItem key={d.id} value={String(d.id)} disabled={linked.has(d.id)} onSelect={() => link(d.id)}>
                            <FileText />
                            <span className="flex-1 truncate">{d.title}</span>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    )}
                    <CommandSeparator />
                    <CommandGroup>
                      <CommandItem
                        value="__create__"
                        onSelect={() => {
                          setOpen(false);
                          setCreating(true);
                        }}
                      >
                        <FilePlus2 />
                        {t("createDoc")}
                      </CommandItem>
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>
        )}
      </div>
      {docs.length ? (
        <ul className="p-1.5">
          {docs.map((d) => (
            <li key={d.id} className="group flex items-center gap-1 rounded-md hover:bg-muted/60">
              <Link href={`/docs/${d.id}`} className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-sm">
                <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{d.title}</span>
              </Link>
              {editable && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="mr-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  onClick={() => unlink(d.id)}
                  disabled={busy === d.id}
                  aria-label={t("unlink")}
                  title={t("unlink")}
                >
                  {busy === d.id ? <Loader2 className="animate-spin" /> : <X />}
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-muted-foreground">{t("noLinkedDocs")}</p>
      )}
      {creating && (
        <CreateDocDialog
          open={creating}
          onOpenChange={setCreating}
          defaults={{ scope: "project", projectId }}
          onCreated={(id) => link(id)}
        />
      )}
      {distilling && (
        <DistillTaskDocDialog
          open={distilling}
          onOpenChange={setDistilling}
          taskKey={taskKey}
          taskTitle={taskTitle}
          projectId={projectId}
        />
      )}
    </div>
  );
}
