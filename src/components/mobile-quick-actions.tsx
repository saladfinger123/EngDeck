"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { BellRing, FileText, FolderKanban, Loader2, Paperclip, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/task-badges";
import { useNewTask } from "@/components/new-task-dialog";
import type { SearchResults } from "@/server/services/search";
import { ApiClientError, api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

const KEY_RE = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

export const MOBILE_OPEN_FOLLOW_UP_EVENT = "engdeck:mobile-open-follow-up";
export const MOBILE_ATTACHMENT_UPLOADED_EVENT = "engdeck:mobile-attachment-uploaded";

type MobileQuickActionsProps =
  | {
      mode: "dashboard";
    }
  | {
      mode: "task";
      taskKey: string;
      editable: boolean;
      onOpenFollowUp?: () => void;
      onAttachmentUploaded?: () => void;
    };

export function MobileQuickActions(props: MobileQuickActionsProps) {
  if (props.mode === "task") {
    return <TaskMobileQuickBar {...props} />;
  }
  return <DashboardMobileQuickBar />;
}

function DashboardMobileQuickBar() {
  const td = useTranslations("dashboard");
  const ts = useTranslations("search");
  const tt = useTranslations("topbar");
  const tc = useTranslations("common");
  const router = useRouter();
  const openNewTask = useNewTask();
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ q: string; data: SearchResults } | null>(null);

  const query = q.trim();
  const loading = searchOpen && !!query && results?.q !== query;
  const data = results?.q === query ? results.data : null;

  useEffect(() => {
    if (!searchOpen || !query) return;
    const ctrl = new AbortController();
    const id = window.setTimeout(() => {
      api<SearchResults>(`/search?q=${encodeURIComponent(query)}&limit=6`, { signal: ctrl.signal })
        .then((res) => setResults({ q: query, data: res }))
        .catch(() => undefined);
    }, 180);
    return () => {
      ctrl.abort();
      window.clearTimeout(id);
    };
  }, [searchOpen, query]);

  function jumpFollowUp() {
    const el = document.getElementById("follow-up-queue");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    router.push("/tasks?scope=all&followUp=due&sort=followUp");
  }

  return (
    <>
      <nav
        aria-label={td("mobileQuickBar.label")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-background/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur-md md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-3 gap-2">
          <Button type="button" variant="outline" size="sm" className="h-10 gap-1.5" onClick={jumpFollowUp}>
            <BellRing className="size-4 text-warning" aria-hidden="true" />
            <span className="truncate text-xs">{td("mobileQuickBar.followUp")}</span>
          </Button>
          <Button type="button" variant="outline" size="sm" className="h-10 gap-1.5" onClick={() => setSearchOpen(true)}>
            <Search className="size-4 text-muted-foreground" aria-hidden="true" />
            <span className="truncate text-xs">{td("mobileQuickBar.search")}</span>
          </Button>
          <Button type="button" size="sm" className="h-10 gap-1.5" onClick={() => openNewTask()}>
            <Plus className="size-4" aria-hidden="true" />
            <span className="truncate text-xs">{td("mobileQuickBar.newTask")}</span>
          </Button>
        </div>
      </nav>

      <Dialog
        open={searchOpen}
        onOpenChange={(open) => {
          setSearchOpen(open);
          if (!open) setQ("");
        }}
      >
        <DialogContent className="top-[12%] translate-y-0 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{td("mobileQuickBar.search")}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (KEY_RE.test(query)) {
                setSearchOpen(false);
                router.push(`/tasks/${encodeURIComponent(query.toUpperCase())}`);
              }
            }}
          >
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={tt("search")}
                className="ps-9 pe-8"
              />
              {q && (
                <button
                  type="button"
                  onClick={() => setQ("")}
                  aria-label={tt("clearSearch")}
                  className="absolute top-1/2 end-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          </form>
          <div className="max-h-72 space-y-2 overflow-y-auto text-sm">
            {loading && (
              <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
                <Loader2 className="mr-2 size-4 animate-spin" />
                {tc("loading")}
              </div>
            )}
            {!loading && data && !data.tasks.length && !data.projects.length && !data.docs.length && (
              <p className="py-6 text-center text-xs text-muted-foreground">{ts("empty", { q: query })}</p>
            )}
            {!loading && data && data.projects.length > 0 && (
              <div className="space-y-1">
                {data.projects.map((p) => (
                  <Link
                    key={p.id}
                    href={`/projects/${p.key}`}
                    onClick={() => setSearchOpen(false)}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted"
                  >
                    <FolderKanban className="size-4 shrink-0 text-primary" />
                    <span className="font-mono text-xs text-muted-foreground">{p.key}</span>
                    <span className="truncate font-medium">{p.name}</span>
                  </Link>
                ))}
              </div>
            )}
            {!loading && data && data.tasks.length > 0 && (
              <div className="space-y-1">
                {data.tasks.map((task) => (
                  <Link
                    key={task.id}
                    href={`/tasks/${task.key}`}
                    onClick={() => setSearchOpen(false)}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted"
                  >
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">{task.key}</span>
                    <span className="min-w-0 flex-1 truncate">{task.title}</span>
                    <StatusBadge status={task.status} className="shrink-0" />
                  </Link>
                ))}
              </div>
            )}
            {!loading && data && data.docs.length > 0 && (
              <div className="space-y-1">
                {data.docs.map((doc) => (
                  <Link
                    key={doc.id}
                    href={`/docs/${doc.id}`}
                    onClick={() => setSearchOpen(false)}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted"
                  >
                    <FileText className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{doc.title}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function TaskMobileQuickBar({
  taskKey,
  editable,
  onOpenFollowUp,
  onAttachmentUploaded,
}: Extract<MobileQuickActionsProps, { mode: "task" }>) {
  const t = useTranslations("tasks");
  const ta = useTranslations("attachments");
  const router = useRouter();
  const apiError = useApiError();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function uploadFiles(files: FileList | File[]) {
    const list = [...files];
    if (!list.length || !editable) return;
    setUploading(true);
    let ok = 0;
    try {
      for (const file of list) {
        const form = new FormData();
        form.set("file", file);
        try {
          const res = await fetch(`/api/v1/tasks/${taskKey}/attachments`, {
            method: "POST",
            body: form,
            credentials: "same-origin",
          });
          const json = await res.json().catch(() => null);
          if (!res.ok) {
            if (json?.error?.details?.code === "too_large") {
              toast.error(ta("tooLarge", { name: file.name }));
            } else {
              apiError.show(new ApiClientError(res.status, json?.error?.code ?? "internal", json?.error?.message ?? ""));
            }
            continue;
          }
          ok++;
        } catch (err) {
          apiError.show(err);
        }
      }
      if (ok > 0) {
        toast.success(ta("uploaded", { count: ok }));
        window.dispatchEvent(new CustomEvent(MOBILE_ATTACHMENT_UPLOADED_EVENT, { detail: { taskKey } }));
        onAttachmentUploaded?.();
        router.refresh();
      }
    } finally {
      setUploading(false);
    }
  }

  function triggerFollowUp() {
    window.dispatchEvent(new CustomEvent(MOBILE_OPEN_FOLLOW_UP_EVENT, { detail: { taskKey } }));
    onOpenFollowUp?.();
  }

  return (
    <nav
      aria-label={t("mobileQuickBar.label")}
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-background/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur-md md:hidden",
      )}
    >
      <div className="mx-auto grid max-w-md grid-cols-2 gap-2">
        <Button type="button" variant="outline" size="sm" className="h-10 gap-1.5" onClick={triggerFollowUp}>
          <BellRing className="size-4 text-primary" aria-hidden="true" />
          <span className="truncate text-xs">{t("mobileQuickBar.followUp")}</span>
        </Button>
        <Button
          type="button"
          size="sm"
          className="h-10 gap-1.5"
          disabled={!editable || uploading}
          onClick={() => fileRef.current?.click()}
        >
          {uploading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Paperclip className="size-4" aria-hidden="true" />}
          <span className="truncate text-xs">{uploading ? ta("uploading") : t("mobileQuickBar.attach")}</span>
        </Button>
      </div>
      {editable && (
        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void uploadFiles(e.target.files);
            e.target.value = "";
          }}
        />
      )}
    </nav>
  );
}
