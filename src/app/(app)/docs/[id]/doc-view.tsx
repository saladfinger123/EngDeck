"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useAppData } from "@/components/app-data";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  FileSearch2,
  FileText,
  History,
  Link2,
  ListChecks,
  ListTree,
  Loader2,
  Lock,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Printer,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { RelativeTime } from "@/components/date-label";
import { DocAttachments } from "@/components/docs/doc-attachments";
import {
  DocAiPinnedBadge,
  DocAiPolicyBadge,
  DocDisciplineBadge,
  DocNoBadge,
  DocRevisionBadge,
  DocStatusBadge,
  DocTypeBadge,
} from "@/components/docs/doc-badges";
import { DocSpaceLabel } from "@/components/docs/doc-list-row";
import { DocLintDialog } from "@/components/docs/doc-lint-dialog";
import { DocRevisionsSheet } from "@/components/docs/doc-revisions-sheet";
import { descendantIds, indexTree } from "@/components/docs/tree";
import { LazyRichTextEditor } from "@/components/rich-text/lazy-editor";
import { RichTextView, isRichEmpty, type JSONContent, type RichValue } from "@/components/rich-text/viewer";
import { StatusBadge } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import type { DocDTO } from "@/server/services/docs";
import type { DocTask } from "@/server/services/task-docs";
import {
  DOC_AI_POLICIES,
  DOC_STATUSES,
  DOC_TYPES,
  extractDocHeadings,
  formatDisciplineLabel,
  selectableDisciplines,
  type DocAiPolicy,
  type DocDiscipline,
  type DocHeading,
  type DocStatus,
  type DocType,
} from "@/lib/doc-engineering";
import { ApiClientError, api } from "@/lib/api-client";
import { getInterceptedNavHref } from "@/lib/doc-leave-guard";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { OpenTreeButton, useDocs } from "../docs-shell";

const NONE = "__none__";
const TOC_DEFAULT_WIDTH = 248;
const TOC_MIN_WIDTH = 180;
const TOC_MAX_WIDTH = 360;
const TOC_WIDTH_KEY = "engdeck:docs-toc-width";
const TOC_HIDDEN_KEY = "engdeck:docs-toc-hidden";

function clampTocWidth(width: number) {
  if (!Number.isFinite(width)) return TOC_DEFAULT_WIDTH;
  return Math.min(TOC_MAX_WIDTH, Math.max(TOC_MIN_WIDTH, Math.round(width)));
}

type PendingLeave = { kind: "cancel" } | { kind: "navigate"; href: string };

export function DocView({ doc, tasks, startEditing }: { doc: DocDTO; tasks: DocTask[]; startEditing: boolean }) {
  const t = useTranslations("docs");
  const te = useTranslations("editor");
  const router = useRouter();
  const pathname = usePathname();
  const apiError = useApiError();
  const { openCreate, data: treeData } = useDocs();
  const docUpdatedAtIso = new Date(doc.updatedAt).toISOString();
  const [editing, setEditing] = useState(startEditing);
  const [title, setTitle] = useState(doc.title);
  const [draft, setDraft] = useState<RichValue | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<PendingLeave | null>(null);
  const [flags, setFlags] = useState({ isFavorite: doc.isFavorite, isFollowing: doc.isFollowing, followerCount: doc.followerCount });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [lintOpen, setLintOpen] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const editBaseUpdatedAt = useRef(docUpdatedAtIso);
  const taskRevision = useRef(docUpdatedAtIso);
  const dirty = editing && (title.trim() !== doc.title || draft !== null);

  const [tocWidth, setTocWidth] = useState(TOC_DEFAULT_WIDTH);
  const [tocHidden, setTocHidden] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const storedHidden = window.localStorage.getItem(TOC_HIDDEN_KEY);
        if (storedHidden === "true") setTocHidden(true);
        const storedWidth = Number(window.localStorage.getItem(TOC_WIDTH_KEY));
        if (storedWidth > 0) setTocWidth(clampTocWidth(storedWidth));
      } catch {
        // Keep defaults when storage is unavailable.
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const persistTocWidth = useCallback((width: number) => {
    try {
      window.localStorage.setItem(TOC_WIDTH_KEY, String(width));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const handleTocWidthChange = useCallback(
    (nextWidth: number, persist = false) => {
      const clamped = clampTocWidth(nextWidth);
      setTocWidth(clamped);
      if (persist) persistTocWidth(clamped);
    },
    [persistTocWidth],
  );

  const resetTocWidth = useCallback(() => {
    setTocWidth(TOC_DEFAULT_WIDTH);
    persistTocWidth(TOC_DEFAULT_WIDTH);
  }, [persistTocWidth]);

  const toggleTocHidden = useCallback(() => {
    setTocHidden((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(TOC_HIDDEN_KEY, String(next));
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  const headings = useMemo(() => (editing ? [] : extractDocHeadings(doc.content)), [doc.content, editing]);
  const hasToc = !editing && headings.length >= 2;
  const showToc = hasToc && !tocHidden;

  useEffect(() => {
    if (!editing) {
      editBaseUpdatedAt.current = docUpdatedAtIso;
      taskRevision.current = docUpdatedAtIso;
    }
  }, [docUpdatedAtIso, editing]);

  useEffect(() => {
    if (startEditing) {
      router.replace(pathname, { scroll: false });
    }
    // Only strip ?edit=1 once after creating a page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (startEditing && editing && doc.title) titleRef.current?.focus();
  }, [doc.title, editing, startEditing]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const onLinkClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const targetHref = getInterceptedNavHref({
        href: anchor.getAttribute("href"),
        target: anchor.getAttribute("target"),
        hasDownload: anchor.hasAttribute("download"),
        currentHref: window.location.href,
      });
      if (!targetHref) return;
      e.preventDefault();
      e.stopPropagation();
      setPendingLeave({ kind: "navigate", href: targetHref });
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", onLinkClick, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", onLinkClick, true);
    };
  }, [dirty]);

  function enterEdit() {
    editBaseUpdatedAt.current = docUpdatedAtIso;
    setTitle(doc.title);
    setDraft(null);
    setEditing(true);
  }

  function resetEditState() {
    setTitle(doc.title);
    setDraft(null);
    setEditing(false);
  }

  async function save(value: RichValue | null = draft): Promise<boolean> {
    const nextTitle = title.trim();
    if (!nextTitle) {
      titleRef.current?.focus();
      return false;
    }
    setSaving(true);
    try {
      const body: Record<string, unknown> = {};
      if (nextTitle !== doc.title) body.title = nextTitle;
      if (value) body.content = value.empty ? null : value.json;
      if (Object.keys(body).length) {
        body.expectedUpdatedAt = editBaseUpdatedAt.current;
        const saved = await api<DocDTO>(`/docs/${doc.id}`, { method: "PATCH", body });
        const nextIso = new Date(saved.updatedAt).toISOString();
        editBaseUpdatedAt.current = nextIso;
        taskRevision.current = nextIso;
      }
      toast.success(t("saved"));
      setEditing(false);
      setDraft(null);
      router.refresh();
      return true;
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 409 || err.code === "conflict")) {
        toast.error(t("saveConflict"));
      } else {
        apiError.show(err);
      }
      return false;
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    if (dirty) {
      setPendingLeave({ kind: "cancel" });
      return;
    }
    resetEditState();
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
      toast.success(t("deleted"));
      router.replace(doc.parentId ? `/docs/${doc.parentId}` : "/docs");
      router.refresh();
    } catch (err) {
      apiError.show(err);
    }
  }

  const newSub = () => openCreate({ scope: doc.scope, departmentId: doc.departmentId, projectId: doc.projectId, parentId: doc.id });
  const descendantCount = useMemo(
    () => descendantIds(indexTree(treeData.nodes).byParent, doc.id).size,
    [treeData.nodes, doc.id],
  );

  return (
    <div className={cn("mx-auto w-full p-4 sm:p-6 lg:px-8 lg:py-8", showToc ? "max-w-[1440px]" : "max-w-5xl")}>
      <div className="vx-print-hide mb-5 flex flex-wrap items-center gap-2">
        <OpenTreeButton />
        <nav className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-sm text-muted-foreground">
          <Link
            href={doc.scope === "project" && doc.project?.key ? `/projects/${doc.project.key}?tab=docs` : "/docs"}
            className="shrink-0 hover:text-foreground"
          >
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
              <Button variant="ghost" size="sm" onClick={cancel} disabled={saving}>
                {t("cancelEdit")}
              </Button>
              <Button size="sm" onClick={() => void save()} disabled={saving}>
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
              <Button variant="ghost" size="sm" onClick={() => setHistoryOpen(true)} title={t("revisions.title")}>
                <History />
                <span className="hidden sm:inline">{t("revisions.button")}</span>
                {doc.revisionCount > 0 && <span className="text-xs text-muted-foreground tabular">{doc.revisionCount}</span>}
              </Button>
              {hasToc && (
                <Button
                  variant={tocHidden ? "ghost" : "secondary"}
                  size="sm"
                  className="hidden xl:inline-flex"
                  onClick={toggleTocHidden}
                  aria-pressed={!tocHidden}
                  title={tocHidden ? t("showToc") : t("hideToc")}
                >
                  {tocHidden ? <PanelRightOpen /> : <PanelRightClose />}
                  <span>{t("toc")}</span>
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => window.print()} title={t("export.printPdf")}>
                <Printer />
                <span className="hidden lg:inline">{t("export.printPdf")}</span>
              </Button>
              {doc.canEdit && (
                <Button variant="outline" size="sm" onClick={enterEdit}>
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
                  {doc.project?.key && (
                    <DropdownMenuItem onSelect={() => setLintOpen(true)}>
                      <FileSearch2 />
                      {t("lint.button")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => setHistoryOpen(true)}>
                    <History />
                    {t("revisions.title")}
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <a href={`/api/v1/docs/${doc.id}/export?format=md`} download>
                      <Download />
                      {t("export.markdown")}
                    </a>
                  </DropdownMenuItem>
                  {descendantCount > 0 && (
                    <DropdownMenuItem asChild>
                      <a href={`/api/v1/docs/${doc.id}/export?format=md&includeChildren=true`} download>
                        <Download />
                        {t("export.markdownTree", { count: descendantCount + 1 })}
                      </a>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => window.print()}>
                    <Printer />
                    {t("export.printPdf")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      void navigator.clipboard?.writeText(window.location.href);
                      toast.success(t("copyLink"));
                    }}
                  >
                    <Link2 />
                    {t("copyLink")}
                  </DropdownMenuItem>
                  {doc.canDelete && (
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

      {doc.docStatus === "superseded" && (
        <div
          role="alert"
          className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning"
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="size-4 shrink-0" />
            <span>{t("engineering.supersededBanner")}</span>
          </div>
          {doc.supersededBy && (
            <Link
              href={`/docs/${doc.supersededBy.id}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("engineering.goToReplacement", {
                title: [doc.supersededBy.docNo, doc.supersededBy.title, doc.supersededBy.revision].filter(Boolean).join(" · "),
              })}
              <ArrowRight className="size-3.5" />
            </Link>
          )}
        </div>
      )}

      <div
        className={cn(showToc && "xl:grid xl:grid-cols-[minmax(0,1fr)_var(--docs-toc-w)] xl:items-start xl:gap-8")}
        style={showToc ? ({ "--docs-toc-w": `${tocWidth}px` } as React.CSSProperties) : undefined}
      >
        <div className="min-w-0">
          {editing ? (
            <input
              ref={titleRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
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

          <DocControlCard
            doc={doc}
            onMetaSaved={(updatedAt) => {
              editBaseUpdatedAt.current = updatedAt;
              taskRevision.current = updatedAt;
            }}
          />

          <div className="mt-6">
            {editing ? (
              <>
                <LazyRichTextEditor
                  content={doc.content}
                  size="lg"
                  autoFocus={!startEditing || !!doc.title}
                  placeholder={t("bodyPlaceholder")}
                  onChange={(value) => setDraft(value)}
                  onSubmit={(v) => void save(v)}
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
                disabled={!doc.canEdit}
                onClick={enterEdit}
                className="vx-print-hide w-full rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground transition-colors enabled:hover:border-primary/40 enabled:hover:text-foreground"
              >
                {doc.canEdit ? t("bodyPlaceholder") : t("emptyBody")}
              </button>
            ) : (
              <RichTextView
                content={doc.content}
                size="lg"
                withHeadingIds
                onTaskToggle={doc.canEdit ? toggleTask : undefined}
              />
            )}
          </div>

          {!editing && <DocAttachments docId={doc.id} editable={doc.canEdit} />}

          {!editing && (doc.children.length > 0 || doc.canEdit) && (
            <section className="mt-10">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-medium">{t("subpages")}</h2>
                {doc.canEdit && (
                  <Button variant="ghost" size="xs" className="vx-print-hide" onClick={newSub}>
                    <FilePlus2 />
                    {t("newSub")}
                  </Button>
                )}
              </div>
              {doc.children.length ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {doc.children.map((c) => (
                    <Link
                      key={c.id}
                      href={`/docs/${c.id}`}
                      className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2.5 text-sm transition-colors hover:border-primary/30 hover:bg-muted/40"
                    >
                      {c.pinnedForAi ? (
                        <Sparkles className="size-4 shrink-0 text-agent" />
                      ) : (
                        <FileText className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <DocNoBadge docNo={c.docNo} />
                      <span className={cn("min-w-0 flex-1 truncate", c.docStatus === "superseded" && "line-through text-muted-foreground")}>
                        {c.title}
                      </span>
                      <RelativeTime date={c.updatedAt} className="shrink-0 text-xs text-muted-foreground" />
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

          {!editing && (
            <section className="mt-6">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-medium">
                <Link2 className="size-4 text-muted-foreground" />
                {t("backlinks")}
                {doc.backlinks.length > 0 && (
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground tabular">
                    {doc.backlinks.length}
                  </span>
                )}
              </h2>
              {doc.backlinks.length ? (
                <ul className="divide-y rounded-lg border bg-card">
                  {doc.backlinks.map((b) => (
                    <li key={b.id}>
                      <Link href={`/docs/${b.id}`} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm hover:bg-muted/40">
                        <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                        <DocNoBadge docNo={b.docNo} />
                        <span className="min-w-0 flex-1 truncate font-medium">{b.title}</span>
                        <DocRevisionBadge revision={b.revision} />
                        {b.docStatus && b.docStatus !== "effective" && <DocStatusBadge status={b.docStatus} />}
                        <RelativeTime date={b.updatedAt} className="text-xs text-muted-foreground" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t("noBacklinks")}</p>
              )}
            </section>
          )}
        </div>

        {showToc && <DocToc headings={headings} width={tocWidth} onWidthChange={handleTocWidthChange} onResetWidth={resetTocWidth} onHide={toggleTocHidden} />}
      </div>

      <DocRevisionsSheet docId={doc.id} canEdit={doc.canEdit} open={historyOpen} onOpenChange={setHistoryOpen} />
      {doc.project?.key && <DocLintDialog open={lintOpen} onOpenChange={setLintOpen} defaultProjectKey={doc.project.key} />}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { title: doc.title })}</AlertDialogTitle>
            <AlertDialogDescription>
              {descendantCount > 0 ? t("deleteBodyWithSubpages", { count: descendantCount }) : t("deleteBody")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancelEdit")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={pendingLeave !== null} onOpenChange={(open) => { if (!open && !saving) setPendingLeave(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("leaveConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("leaveConfirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setPendingLeave(null)}
            >
              {t("continueEditing")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={saving}
              onClick={() => {
                const target = pendingLeave;
                setPendingLeave(null);
                resetEditState();
                if (target?.kind === "navigate") router.push(target.href);
              }}
            >
              {t("discardAndLeave")}
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={async () => {
                const target = pendingLeave;
                const ok = await save();
                setPendingLeave(null);
                if (ok && target?.kind === "navigate") router.push(target.href);
              }}
            >
              {saving && <Loader2 className="animate-spin" />}
              {t("saveAndLeave")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function DocControlCard({ doc, onMetaSaved }: { doc: DocDTO; onMetaSaved?: (updatedAt: string) => void }) {
  const t = useTranslations("docs.engineering");
  const td = useTranslations("docs");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { meta } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const { data } = useDocs();
  const [editingMeta, setEditingMeta] = useState(false);
  const [saving, setSaving] = useState(false);
  const initialForm = useCallback(
    () => ({
      parentId: doc.parentId ?? null,
      docNo: doc.docNo ?? "",
      docType: doc.docType ?? null,
      discipline: doc.discipline ?? null,
      revision: doc.revision ?? "",
      docStatus: doc.docStatus,
      supersededByDocId: doc.supersededByDocId ?? null,
      sourceParty: doc.sourceParty ?? "",
      effectiveDate: doc.effectiveDate ?? "",
      pinnedForAi: doc.pinnedForAi,
      aiPolicy: doc.aiPolicy,
    }),
    [doc],
  );
  const [form, setForm] = useState(initialForm);

  const parentOptions = useMemo(() => {
    const spaceNodes = data.nodes.filter((n) => {
      if (doc.scope === "project") return n.scope === "project" && n.projectId === doc.projectId;
      if (doc.scope === "department") return n.scope === "department" && n.departmentId === doc.departmentId;
      return n.scope === "org";
    });
    const idx = indexTree(spaceNodes);
    const blocked = descendantIds(idx.byParent, doc.id);
    blocked.add(doc.id);
    const sk = doc.scope === "project" ? `project:${doc.projectId}` : doc.scope === "department" ? `department:${doc.departmentId}` : "org";
    const out: Array<{ id: number; title: string; depth: number }> = [];
    const walk = (list: typeof spaceNodes, depth: number) => {
      for (const n of list) {
        if (blocked.has(n.id)) continue;
        out.push({ id: n.id, title: n.title, depth });
        walk(idx.byParent.get(n.id) ?? [], depth + 1);
      }
    };
    walk(idx.roots.get(sk) ?? [], 0);
    return out;
  }, [data.nodes, doc.departmentId, doc.id, doc.projectId, doc.scope]);

  const replacementOptions = useMemo(() => {
    const filtered = data.nodes
      .filter((n) => {
        if (n.id === doc.id) return false;
        if (doc.scope === "project") return n.projectId === doc.projectId;
        if (doc.scope === "department") return n.scope === "department" && n.departmentId === doc.departmentId;
        return n.scope === "org";
      })
      .slice(0, 100)
      .map((n) => ({ id: n.id, docNo: n.docNo, title: n.title, revision: n.revision }));
    if (doc.supersededBy && !filtered.some((n) => n.id === doc.supersededBy!.id)) {
      filtered.unshift(doc.supersededBy);
    }
    return filtered;
  }, [data.nodes, doc.departmentId, doc.id, doc.projectId, doc.scope, doc.supersededBy]);

  async function saveMeta(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await api<DocDTO>(`/docs/${doc.id}`, {
        method: "PATCH",
        body: {
          parentId: form.parentId,
          docNo: form.docNo.trim() || null,
          docType: form.docType,
          discipline: form.discipline,
          revision: form.revision.trim() || null,
          docStatus: form.docStatus,
          supersededByDocId: form.docStatus === "superseded" ? form.supersededByDocId : null,
          sourceParty: form.sourceParty.trim() || null,
          effectiveDate: form.effectiveDate || null,
          pinnedForAi: form.pinnedForAi,
          aiPolicy: form.aiPolicy,
        },
      });
      if (saved?.updatedAt) onMetaSaved?.(new Date(saved.updatedAt).toISOString());
      toast.success(t("metaSaved"));
      setEditingMeta(false);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setSaving(false);
    }
  }

  if (!editingMeta) {
    const hasCustomMeta =
      doc.docNo || doc.docType || doc.discipline || doc.revision || doc.sourceParty || doc.effectiveDate || doc.pinnedForAi || doc.docStatus !== "effective" || doc.aiPolicy !== "editable";
    return (
      <div className="mt-4 rounded-xl border bg-card/80 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <DocNoBadge docNo={doc.docNo} />
            <DocTypeBadge docType={doc.docType} />
            <DocDisciplineBadge discipline={doc.discipline} />
            <DocRevisionBadge revision={doc.revision} />
            <DocStatusBadge status={doc.docStatus} />
            <DocAiPinnedBadge pinned={doc.pinnedForAi} />
            <DocAiPolicyBadge policy={doc.aiPolicy} />
            {doc.sourceParty && (
              <span className="text-xs text-muted-foreground">
                · {t("fields.sourceParty")}: <span className="text-foreground/85">{doc.sourceParty}</span>
              </span>
            )}
            {doc.effectiveDate && (
              <span className="font-mono text-xs text-muted-foreground tabular">
                · {doc.effectiveDate}
              </span>
            )}
            {!hasCustomMeta && (
              <span className="text-xs text-muted-foreground">{t("metaEmptyHint")}</span>
            )}
          </div>
          {doc.canEdit && (
            <Button
              variant="ghost"
              size="xs"
              className="vx-print-hide"
              onClick={() => {
                setForm(initialForm());
                setEditingMeta(true);
              }}
            >
              <SlidersHorizontal className="size-3.5" />
              {t("editMeta")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={saveMeta} className="mt-4 space-y-3 rounded-xl border border-primary/25 bg-card p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-foreground">{t("headerTitle")}</p>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              setForm(initialForm());
              setEditingMeta(false);
            }}
            disabled={saving}
          >
            <X className="size-3.5" />
            {tc("cancel")}
          </Button>
          <Button type="submit" size="xs" disabled={saving}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            {tc("save")}
          </Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="grid gap-1">
          <Label className="text-xs">{t("fields.parent")}</Label>
          <Select
            value={form.parentId ? String(form.parentId) : NONE}
            onValueChange={(v) => setForm((f) => ({ ...f, parentId: v === NONE ? null : Number(v) }))}
            disabled={!doc.canDelete}
          >
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{td("create.noParent")}</SelectItem>
              {parentOptions.map((p) => (
                <SelectItem key={p.id} value={String(p.id)}>
                  <span style={{ paddingLeft: p.depth * 10 }} className="truncate">
                    {p.title}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">{t("fields.docNo")}</Label>
          <Input value={form.docNo} onChange={(e) => setForm((f) => ({ ...f, docNo: e.target.value }))} maxLength={80} placeholder="e.g. PJ-CO-001" className="h-8 font-mono text-xs" />
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">{t("fields.docType")}</Label>
          <Select value={form.docType ?? NONE} onValueChange={(v) => setForm((f) => ({ ...f, docType: v === NONE ? null : (v as DocType) }))}>
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{tc("none")}</SelectItem>
              {DOC_TYPES.map((dt) => (
                <SelectItem key={dt} value={dt}>{t(`docType.${dt}`)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">{t("fields.discipline")}</Label>
          <Select value={form.discipline ?? NONE} onValueChange={(v) => setForm((f) => ({ ...f, discipline: v === NONE ? null : (v as DocDiscipline) }))}>
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{tc("none")}</SelectItem>
              {selectableDisciplines(meta.disciplines, form.discipline).map((ds) => (
                <SelectItem key={ds.code} value={ds.code}>{formatDisciplineLabel(ds, locale)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">{t("fields.revision")}</Label>
          <Input value={form.revision} onChange={(e) => setForm((f) => ({ ...f, revision: e.target.value }))} maxLength={24} placeholder="Rev 0" className="h-8 font-mono text-xs" />
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">{t("fields.docStatus")}</Label>
          <Select value={form.docStatus} onValueChange={(v) => setForm((f) => ({ ...f, docStatus: v as DocStatus }))}>
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DOC_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>{t(`docStatus.${st}`)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">{t("fields.effectiveDate")}</Label>
          <Input type="date" value={form.effectiveDate} onChange={(e) => setForm((f) => ({ ...f, effectiveDate: e.target.value }))} className="h-8 text-xs" />
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">{t("fields.sourceParty")}</Label>
          <Input value={form.sourceParty} onChange={(e) => setForm((f) => ({ ...f, sourceParty: e.target.value }))} maxLength={120} placeholder={t("sourcePlaceholder")} className="h-8 text-xs" />
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">{t("fields.aiPolicy")}</Label>
          <Select value={form.aiPolicy} onValueChange={(v) => setForm((f) => ({ ...f, aiPolicy: v as DocAiPolicy }))}>
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DOC_AI_POLICIES.map((ap) => (
                <SelectItem key={ap} value={ap}>{t(`aiPolicy.${ap}`)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-2.5 py-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
            <Sparkles className="size-3.5 text-agent" />
            {t("fields.pinnedForAi")}
          </span>
          <Switch checked={form.pinnedForAi} onCheckedChange={(v) => setForm((f) => ({ ...f, pinnedForAi: v }))} />
        </div>
        {form.docStatus === "superseded" && (
          <div className="grid gap-1 sm:col-span-2 lg:col-span-3">
            <Label className="text-xs">{t("fields.supersededBy")}</Label>
            <Select
              value={form.supersededByDocId ? String(form.supersededByDocId) : NONE}
              onValueChange={(v) => setForm((f) => ({ ...f, supersededByDocId: v === NONE ? null : Number(v) }))}
            >
              <SelectTrigger className="h-8 w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{tc("none")}</SelectItem>
                {replacementOptions.map((n) => (
                  <SelectItem key={n.id} value={String(n.id)}>
                    {[n.docNo, n.title, n.revision].filter(Boolean).join(" · ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
    </form>
  );
}

function DocToc({
  headings,
  width,
  onWidthChange,
  onResetWidth,
  onHide,
}: {
  headings: DocHeading[];
  width: number;
  onWidthChange: (width: number, persist?: boolean) => void;
  onResetWidth: () => void;
  onHide: () => void;
}) {
  const t = useTranslations("docs");
  const [activeId, setActiveId] = useState<string>(headings[0]?.id ?? "");
  const [resizing, setResizing] = useState(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const els = headings.map((h) => document.getElementById(h.id)).filter((el): el is HTMLElement => el !== null);
    if (!els.length) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) setActiveId(visible[0].target.id);
      },
      { rootMargin: "-72px 0px -70% 0px", threshold: 0.1 },
    );
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [headings]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragCleanupRef.current?.();

    const startX = e.clientX;
    const startWidth = width;
    const rtl = document.dir === "rtl";
    let latest = startWidth;

    setResizing(true);
    document.body.classList.add("select-none", "cursor-col-resize");

    const onMove = (ev: PointerEvent) => {
      // Right-hand panel grows when dragging its left border further left.
      const delta = rtl ? ev.clientX - startX : startX - ev.clientX;
      latest = clampTocWidth(startWidth + delta);
      onWidthChange(latest, false);
    };

    const finish = () => {
      cleanup();
      onWidthChange(latest, true);
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      document.body.classList.remove("select-none", "cursor-col-resize");
      setResizing(false);
      dragCleanupRef.current = null;
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  const onResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = clampTocWidth(width + 16);
    else if (e.key === "ArrowRight") next = clampTocWidth(width - 16);
    else if (e.key === "Home") next = TOC_MIN_WIDTH;
    else if (e.key === "End") next = TOC_MAX_WIDTH;
    if (next === null) return;
    e.preventDefault();
    onWidthChange(next, true);
  };

  return (
    <aside
      className="vx-print-hide relative sticky top-20 hidden max-h-[calc(100svh-6rem)] overflow-y-auto border-s ps-4 pe-1 [scrollbar-width:thin] xl:block"
      aria-label={t("toc")}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("resizeToc")}
        aria-valuemin={TOC_MIN_WIDTH}
        aria-valuemax={TOC_MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        title={t("resizeToc")}
        onPointerDown={startResize}
        onDoubleClick={onResetWidth}
        onKeyDown={onResizeKeyDown}
        className="group/resize absolute inset-y-0 -start-1 z-20 flex w-2 cursor-col-resize items-stretch justify-center outline-none"
      >
        <span
          className={cn(
            "my-1 w-0.5 rounded-full transition-colors",
            resizing
              ? "bg-primary/70"
              : "bg-transparent group-hover/resize:bg-primary/50 group-focus-visible/resize:bg-primary/60",
          )}
        />
      </div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <ListTree className="size-3.5" />
          {t("toc")}
        </p>
        <Button type="button" variant="ghost" size="icon-xs" onClick={onHide} aria-label={t("hideToc")} title={t("hideToc")}>
          <PanelRightClose className="size-3.5" />
        </Button>
      </div>
      <ul className="space-y-1 text-xs">
        {headings.map((h) => (
          <li key={h.id} style={{ paddingInlineStart: (h.level - 1) * 10 }}>
            <a
              href={`#${h.id}`}
              onClick={(e) => {
                e.preventDefault();
                const el = document.getElementById(h.id);
                if (el) {
                  el.scrollIntoView({ behavior: "smooth", block: "start" });
                  setActiveId(h.id);
                }
              }}
              className={cn(
                "block line-clamp-2 break-words rounded py-0.5 leading-snug transition-colors hover:text-foreground",
                activeId === h.id ? "font-medium text-primary" : "text-muted-foreground",
              )}
              title={h.text}
            >
              {h.text}
            </a>
          </li>
        ))}
      </ul>
    </aside>
  );
}
