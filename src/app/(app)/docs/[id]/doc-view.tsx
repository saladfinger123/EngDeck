"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChevronRight, Eye, EyeOff, FilePlus2, FileText, Link2, ListChecks, Loader2, Lock, MoreHorizontal, Pencil, Star, Trash2 } from "lucide-react";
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RelativeTime } from "@/components/date-label";
import { DocSpaceLabel } from "@/components/docs/doc-list-row";
import { LazyRichTextEditor } from "@/components/rich-text/lazy-editor";
import { RichTextView, isRichEmpty, type JSONContent, type RichValue } from "@/components/rich-text/viewer";
import { StatusBadge } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { DocDTO } from "@/server/services/docs";
import type { DocTask } from "@/server/services/task-docs";
import { api } from "@/lib/api-client";
import { useAppData } from "@/components/app-data";
import { docDraftKey, readDocDraft, type DocDraft } from "@/lib/doc-draft";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { OpenTreeButton, useDocs } from "../docs-shell";

export function DocView({ doc, tasks, startEditing }: { doc: DocDTO; tasks: DocTask[]; startEditing: boolean }) {
  const t = useTranslations("docs");
  const te = useTranslations("editor");
  const router = useRouter();
  const pathname = usePathname();
  const apiError = useApiError();
  const { me } = useAppData();
  const { openCreate } = useDocs();
  const storageKey = docDraftKey(me.id, doc.id);
  const baseUpdatedAt = new Date(doc.updatedAt).toISOString();
  const [editing, setEditing] = useState(startEditing);
  const [title, setTitle] = useState(doc.title);
  const [draft, setDraft] = useState<RichValue | null>(null);
  const [recovery, setRecovery] = useState<DocDraft | null>(null);
  const [recoveryChecked, setRecoveryChecked] = useState(!doc.canEdit);
  const [storageError, setStorageError] = useState(false);
  const [editorVersion, setEditorVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [flags, setFlags] = useState({ isFavorite: doc.isFavorite, isFollowing: doc.isFollowing, followerCount: doc.followerCount });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const latestTitle = useRef(doc.title);
  const latestValue = useRef<RichValue | null>(null);
  const taskRevision = useRef(baseUpdatedAt);
  const pendingDraft = useRef<DocDraft | null>(null);
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = editing && (title.trim() !== doc.title || draft !== null);
  const editReady = editing && recoveryChecked && recovery === null;

  useEffect(() => { taskRevision.current = baseUpdatedAt; }, [baseUpdatedAt]);

  const flushDraft = useCallback(() => {
    if (pendingTimer.current) clearTimeout(pendingTimer.current);
    pendingTimer.current = null;
    const next = pendingDraft.current;
    if (!next) return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(next));
      setStorageError(false);
      pendingDraft.current = null;
    } catch {
      setStorageError(true);
    }
  }, [storageKey]);

  const clearStoredDraft = useCallback(() => {
    if (pendingTimer.current) clearTimeout(pendingTimer.current);
    pendingTimer.current = null;
    pendingDraft.current = null;
    try {
      window.sessionStorage.removeItem(storageKey);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [storageKey]);

  const queueDraft = useCallback(() => {
    if (latestTitle.current.trim() === doc.title && latestValue.current === null) {
      clearStoredDraft();
      return;
    }
    pendingDraft.current = { title: latestTitle.current, value: latestValue.current, baseUpdatedAt };
    if (pendingTimer.current) clearTimeout(pendingTimer.current);
    pendingTimer.current = setTimeout(flushDraft, 250);
  }, [baseUpdatedAt, clearStoredDraft, doc.title, flushDraft]);

  useEffect(() => {
    if (!doc.canEdit) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        setRecovery(readDocDraft(window.sessionStorage, storageKey));
      } catch {
        setStorageError(true);
      } finally {
        setRecoveryChecked(true);
      }
    });
    return () => { active = false; };
  }, [doc.canEdit, storageKey]);

  useEffect(() => {
    window.addEventListener("pagehide", flushDraft);
    return () => {
      window.removeEventListener("pagehide", flushDraft);
      flushDraft();
    };
  }, [flushDraft]);

  useEffect(() => {
    if (startEditing) {
      router.replace(pathname, { scroll: false });
    }
    // Only strip ?edit=1 once after creating a page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (startEditing && editReady && doc.title) titleRef.current?.focus();
  }, [doc.title, editReady, startEditing]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save(value: RichValue | null = draft) {
    const nextTitle = title.trim();
    if (!nextTitle) {
      titleRef.current?.focus();
      return;
    }
    latestValue.current = value;
    queueDraft();
    flushDraft();
    setSaving(true);
    try {
      const body: Record<string, unknown> = {};
      if (nextTitle !== doc.title) body.title = nextTitle;
      if (value) body.content = value.empty ? null : value.json;
      if (Object.keys(body).length) await api(`/docs/${doc.id}`, { method: "PATCH", body });
      toast.success(t("saved"));
      clearStoredDraft();
      setEditing(false);
      setDraft(null);
      latestValue.current = null;
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    if (dirty && !window.confirm(t("discardConfirm"))) return;
    clearStoredDraft();
    setTitle(doc.title);
    setDraft(null);
    latestTitle.current = doc.title;
    latestValue.current = null;
    setEditing(false);
  }

  function restoreDraft() {
    if (!recovery) return;
    latestTitle.current = recovery.title;
    latestValue.current = recovery.value;
    setTitle(recovery.title);
    setDraft(recovery.value);
    setEditing(true);
    setEditorVersion((v) => v + 1);
    setRecovery(null);
  }

  function discardRecoveredDraft() {
    clearStoredDraft();
    setRecovery(null);
  }

  async function toggle(flag: "favorite" | "follow") {
    const key = flag === "favorite" ? "isFavorite" : "isFollowing";
    const on = !flags[key];
    setFlags((f) => ({ ...f, [key]: on, followerCount: flag === "follow" ? f.followerCount + (on ? 1 : -1) : f.followerCount }));
    try {
      await api(`/docs/${doc.id}/${flag}`, { method: on ? "PUT" : "DELETE" });
      router.refresh();
    } catch (err) {
      setFlags((f) => ({ ...f, [key]: !on, followerCount: flag === "follow" ? f.followerCount + (on ? -1 : 1) : f.followerCount }));
      apiError.show(err);
    }
  }

  async function toggleTask(content: JSONContent) {
    try {
      const saved = await api<DocDTO>(`/docs/${doc.id}`, {
        method: "PATCH",
        body: { content, expectedUpdatedAt: taskRevision.current },
      });
      taskRevision.current = new Date(saved.updatedAt).toISOString();
      router.refresh();
      return true;
    } catch (err) {
      apiError.show(err);
      router.refresh();
      return false;
    }
  }

  async function remove() {
    try {
      await api(`/docs/${doc.id}`, { method: "DELETE" });
      clearStoredDraft();
      toast.success(t("deleted"));
      router.replace(doc.parentId ? `/docs/${doc.parentId}` : "/docs");
      router.refresh();
    } catch (err) {
      apiError.show(err);
    }
  }

  const newSub = () => openCreate({ scope: doc.scope, departmentId: doc.departmentId, projectId: doc.projectId, parentId: doc.id });

  return (
    <div className="mx-auto w-full max-w-4xl p-4 sm:p-6 lg:px-10 lg:py-8">
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <OpenTreeButton />
        <nav className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-sm text-muted-foreground">
          <Link href="/docs" className="shrink-0 hover:text-foreground">
            <DocSpaceLabel doc={doc} orgLabel={t("orgSpace")} />
          </Link>
          {doc.path.map((p) => (
            <span key={p.id} className="flex min-w-0 items-center gap-1">
              <ChevronRight className="size-3.5 shrink-0" />
              <Link href={`/docs/${p.id}`} className="max-w-48 truncate hover:text-foreground">
                {p.title}
              </Link>
            </span>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          {editing ? (
            <>
              {dirty && <span className="mr-1 text-xs text-muted-foreground">{t("unsaved")}</span>}
              <Button variant="ghost" size="sm" onClick={cancel} disabled={saving || !editReady}>
                {t("cancelEdit")}
              </Button>
              <Button size="sm" onClick={() => save()} disabled={saving || !editReady}>
                {saving && <Loader2 className="animate-spin" />}
                {t("save")}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => toggle("favorite")}
                aria-pressed={flags.isFavorite}
                aria-label={flags.isFavorite ? t("unfavorite") : t("favorite")}
                title={flags.isFavorite ? t("unfavorite") : t("favorite")}
              >
                <Star className={cn(flags.isFavorite && "fill-amber-400 text-amber-500")} />
              </Button>
              <Button
                variant={flags.isFollowing ? "secondary" : "ghost"}
                size="sm"
                onClick={() => toggle("follow")}
                aria-pressed={flags.isFollowing}
                title={t("followHint")}
              >
                {flags.isFollowing ? <Eye /> : <EyeOff />}
                {flags.isFollowing ? t("following") : t("follow")}
                {flags.followerCount > 0 && <span className="text-xs text-muted-foreground tabular">{flags.followerCount}</span>}
              </Button>
              {doc.canEdit && (
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <Pencil />
                  {t("edit")}
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="…">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {doc.canEdit && (
                    <DropdownMenuItem onSelect={newSub}>
                      <FilePlus2 />
                      {t("newSub")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onSelect={() => {
                      void navigator.clipboard?.writeText(window.location.href);
                      toast.success(t("copyLink"));
                    }}
                  >
                    <Link2 />
                    {t("copyLink")}
                  </DropdownMenuItem>
                  {doc.canEdit && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                        <Trash2 />
                        {t("delete")}
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </div>

      {storageError && editing && (
        <p role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {t("draftUnavailable")}
        </p>
      )}

      {editReady ? (
        <input
          ref={titleRef}
          value={title}
          onChange={(e) => {
            latestTitle.current = e.target.value;
            setTitle(e.target.value);
            queueDraft();
          }}
          placeholder={t("titlePlaceholder")}
          maxLength={300}
          aria-label={t("create.titleLabel")}
          className="w-full bg-transparent text-2xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground/60 sm:text-3xl"
        />
      ) : (
        <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">{doc.title}</h1>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {doc.updatedBy && (
          <span className="inline-flex items-center gap-1.5">
            <UserAvatar user={doc.updatedBy} size="xs" />
            {t("lastEdited", { name: doc.updatedBy.displayName })}
            <RelativeTime date={doc.updatedAt} />
          </span>
        )}
        {doc.author && doc.author.id !== doc.updatedBy?.id && <span>{t("createdBy", { name: doc.author.displayName })}</span>}
        {!doc.canEdit && (
          <span className="inline-flex items-center gap-1">
            <Lock className="size-3" />
            {t("readOnly")}
          </span>
        )}
      </div>

      <div className="mt-6">
        {editReady ? (
          <>
            <LazyRichTextEditor
              key={editorVersion}
              content={draft?.json ?? doc.content}
              size="lg"
              autoFocus={!startEditing || !!doc.title}
              placeholder={t("bodyPlaceholder")}
              onChange={(value) => {
                latestValue.current = value;
                setDraft(value);
                queueDraft();
              }}
              onSubmit={(v) => save(v)}
              onUploadImage={async (file) => {
                const form = new FormData();
                form.set("file", file);
                const res = await fetch(`/api/v1/docs/${doc.id}/attachments`, { method: "POST", body: form, credentials: "same-origin" });
                const json = await res.json().catch(() => null);
                if (!res.ok) {
                  toast.error(te("imageUploadFailed"));
                  throw new Error(json?.error?.message ?? "upload failed");
                }
                const uploaded = json.data as { url: string };
                return { url: uploaded.url, alt: file.name };
              }}
            />
            <p className="mt-2 text-right text-xs text-muted-foreground">{te("saveHint")}</p>
          </>
        ) : isRichEmpty(doc.content) ? (
          <button
            type="button"
            disabled={!doc.canEdit || !recoveryChecked || recovery !== null}
            onClick={() => setEditing(true)}
            className="w-full rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground transition-colors enabled:hover:border-primary/40 enabled:hover:text-foreground"
          >
            {doc.canEdit ? t("bodyPlaceholder") : t("emptyBody")}
          </button>
        ) : (
          <RichTextView content={doc.content} size="lg" onTaskToggle={doc.canEdit && recoveryChecked && recovery === null ? toggleTask : undefined} />
        )}
      </div>

      {!editing && (doc.children.length > 0 || doc.canEdit) && (
        <section className="mt-10">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-medium">{t("subpages")}</h2>
            {doc.canEdit && (
              <Button variant="ghost" size="xs" onClick={newSub}>
                <FilePlus2 />
                {t("newSub")}
              </Button>
            )}
          </div>
          {doc.children.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {doc.children.map((c) => (
                <Link key={c.id} href={`/docs/${c.id}`} className="flex items-center gap-2.5 rounded-lg border bg-card px-3 py-2.5 text-sm transition-colors hover:border-primary/30 hover:bg-muted/40">
                  <FileText className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>
                  <RelativeTime date={c.updatedAt} className="text-xs text-muted-foreground" />
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t("noPages")}</p>
          )}
        </section>
      )}

      {!editing && (
        <section className="mt-8">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-medium">
            <ListChecks className="size-4 text-muted-foreground" />
            {t("linkedTasks")}
          </h2>
          {tasks.length ? (
            <ul className="divide-y rounded-lg border bg-card">
              {tasks.map((task) => (
                <li key={task.id}>
                  <Link href={`/tasks/${task.key}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted/40">
                    <span className="font-mono text-xs text-muted-foreground">{task.key}</span>
                    <span className="min-w-0 flex-1 truncate">{task.title}</span>
                    <StatusBadge status={task.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("noLinkedTasks")}</p>
          )}
        </section>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { title: doc.title })}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancelEdit")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={recovery !== null}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("draftRecoveryTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {recovery?.baseUpdatedAt !== baseUpdatedAt ? (
                <>
                  {t("draftRecoveryChanged")}{" "}
                  <Link href={`/docs/${doc.id}`} target="_blank" rel="noopener noreferrer">
                    {t("draftViewLatest")}
                  </Link>
                </>
              ) : t("draftRecoveryBody")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={discardRecoveredDraft}>{t("draftDiscard")}</AlertDialogCancel>
            <AlertDialogAction onClick={restoreDraft}>{t("draftRestore")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
