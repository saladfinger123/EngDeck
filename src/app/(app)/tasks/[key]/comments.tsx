"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  Bot,
  CornerDownRight,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Reply,
  SmilePlus,
  Trash2,
  X,
} from "lucide-react";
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAppData } from "@/components/app-data";
import { CommentRichInput, type CommentMemberRef, type CommentRichInputHandle } from "@/components/comment-rich-input";
import { RelativeTime } from "@/components/date-label";
import { EmojiPickerPopover } from "@/components/emoji-picker-popover";
import { EmptyState } from "@/components/empty-state";
import { RichCommentBody } from "@/components/rich-comment-body";
import { UserAvatar } from "@/components/user-avatar";
import type { CommentDTO, CommentReactionDTO } from "@/server/services/comments";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

export function Comments({
  taskKey,
  projectKey,
  comments,
  members = [],
  canComment,
}: {
  taskKey: string;
  projectKey: string;
  comments: CommentDTO[];
  members?: CommentMemberRef[];
  canComment: boolean;
}) {
  const t = useTranslations("comments");
  const { me, users } = useAppData();
  const router = useRouter();
  const apiError = useApiError();

  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<CommentDTO | null>(null);
  const [pending, setPending] = useState(false);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [reactionOverrides, setReactionOverrides] = useState<Record<number, CommentReactionDTO[]>>({});
  const composerRef = useRef<CommentRichInputHandle>(null);

  const mentionCandidates = useMemo(() => {
    const seen = new Set<number>();
    const list: CommentMemberRef[] = [];
    for (const m of members) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        list.push(m);
      }
    }
    for (const u of users) {
      if (!seen.has(u.id)) {
        seen.add(u.id);
        list.push(u);
      }
    }
    return list;
  }, [members, users]);

  const { topLevel, repliesByRoot } = useMemo(() => {
    const byId = new Map(comments.map((c) => [c.id, c]));
    const roots = new Map<number, number>();
    const findRoot = (c: CommentDTO): number => {
      if (roots.has(c.id)) return roots.get(c.id)!;
      const visited = new Set<number>([c.id]);
      let cur = c;
      while (cur.parentId != null && byId.has(cur.parentId) && !visited.has(cur.parentId)) {
        cur = byId.get(cur.parentId)!;
        visited.add(cur.id);
      }
      roots.set(c.id, cur.id);
      return cur.id;
    };

    const top: CommentDTO[] = [];
    const replies = new Map<number, CommentDTO[]>();
    for (const c of comments) {
      const rootId = findRoot(c);
      if (rootId === c.id) {
        top.push(c);
      } else {
        const arr = replies.get(rootId) ?? [];
        arr.push(c);
        replies.set(rootId, arr);
      }
    }
    return { topLevel: top, repliesByRoot: replies };
  }, [comments]);

  const jumpToComment = (id: number) => {
    const el = document.getElementById(`comment-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(id);
  };

  useEffect(() => {
    if (highlightId == null) return;
    const id = window.setTimeout(() => setHighlightId(null), 2200);
    return () => window.clearTimeout(id);
  }, [highlightId]);

  useEffect(() => {
    const handleHash = () => {
      const m = window.location.hash.match(/^#comment-(\d+)$/);
      if (!m) return;
      const targetId = Number(m[1]);
      window.requestAnimationFrame(() => jumpToComment(targetId));
    };
    handleHash();
    window.addEventListener("hashchange", handleHash);
    return () => window.removeEventListener("hashchange", handleHash);
  }, [comments.length]);

  function startReply(target: CommentDTO) {
    setReplyTo(target);
    window.requestAnimationFrame(() => {
      composerRef.current?.focus();
    });
  }

  async function submit() {
    const v = body.trim();
    if (!v || pending) return;
    setPending(true);
    try {
      await api(`/tasks/${taskKey}/comments`, {
        body: {
          body: v,
          ...(replyTo ? { parentId: replyTo.id } : {}),
        },
      });
      setBody("");
      setReplyTo(null);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  async function toggleReaction(commentId: number, emoji: string) {
    try {
      const next = await api<CommentReactionDTO[]>(`/comments/${commentId}/reactions`, {
        body: { emoji },
      });
      setReactionOverrides((prev) => ({ ...prev, [commentId]: next }));
    } catch (err) {
      apiError.show(err);
    }
  }

  return (
    <div className="space-y-6">
      {comments.length === 0 ? (
        <EmptyState compact icon={MessageSquare} description={t("empty")} />
      ) : (
        <ol className="space-y-5">
          {topLevel.map((c) => {
            const replies = repliesByRoot.get(c.id) ?? [];
            return (
              <li key={c.id} className="space-y-3">
                <CommentItem
                  comment={{ ...c, reactions: reactionOverrides[c.id] ?? c.reactions }}
                  allUsers={mentionCandidates}
                  projectKey={projectKey}
                  canComment={canComment}
                  highlighted={highlightId === c.id}
                  onReply={startReply}
                  onJump={jumpToComment}
                  onToggleReaction={toggleReaction}
                />
                {replies.length > 0 && (
                  <ol className="ml-5 space-y-3 border-l-2 border-border/70 pl-4 sm:ml-9">
                    {replies.map((r) => (
                      <li key={r.id}>
                        <CommentItem
                          comment={{ ...r, reactions: reactionOverrides[r.id] ?? r.reactions }}
                          allUsers={mentionCandidates}
                          projectKey={projectKey}
                          canComment={canComment}
                          highlighted={highlightId === r.id}
                          compact
                          onReply={startReply}
                          onJump={jumpToComment}
                          onToggleReaction={toggleReaction}
                        />
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {canComment && (
        <div className="flex gap-3">
          <UserAvatar user={me} size="md" className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            {replyTo && (
              <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/50 px-3 py-1.5 text-xs">
                <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                  <CornerDownRight className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="shrink-0 font-medium text-foreground">
                    {t("replyingTo", { name: replyTo.author?.displayName ?? "—" })}
                  </span>
                  <span className="truncate">{replyTo.body.replace(/\s+/g, " ")}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={t("cancelReply")}
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}
            <CommentRichInput
              inputRef={composerRef}
              value={body}
              onChange={setBody}
              onSubmit={submit}
              projectKey={projectKey}
              users={mentionCandidates}
              placeholder={t("placeholder")}
              footerLeft={<span className="text-xs text-muted-foreground">{t("shortcut")}</span>}
              footerRight={
                <Button size="sm" onClick={submit} disabled={pending || !body.trim()}>
                  {pending && <Loader2 className="animate-spin" />}
                  {t("submit")}
                </Button>
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}

function CommentItem({
  comment,
  allUsers,
  projectKey,
  canComment,
  highlighted,
  compact,
  onReply,
  onJump,
  onToggleReaction,
}: {
  comment: CommentDTO;
  allUsers: CommentMemberRef[];
  projectKey: string;
  canComment: boolean;
  highlighted?: boolean;
  compact?: boolean;
  onReply: (c: CommentDTO) => void;
  onJump: (id: number) => void;
  onToggleReaction: (commentId: number, emoji: string) => void;
}) {
  const t = useTranslations("comments");
  const tc = useTranslations("common");
  const { me } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(comment.body);
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function save() {
    if (!value.trim() || pending) return;
    setPending(true);
    try {
      await api(`/comments/${comment.id}`, { method: "PATCH", body: { body: value.trim() } });
      setEditing(false);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    setDeleting(true);
    try {
      await api(`/comments/${comment.id}`, { method: "DELETE" });
      setConfirmDelete(false);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      id={`comment-${comment.id}`}
      className={cn(
        "group flex gap-3 rounded-xl transition-all",
        highlighted && "bg-primary/5 p-2 -m-2 ring-2 ring-primary/50",
      )}
    >
      <UserAvatar user={comment.author} size={compact ? "sm" : "md"} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="font-medium">{comment.author?.displayName ?? "—"}</span>
          <RelativeTime date={comment.createdAt} className="text-xs text-muted-foreground" />
          {comment.editedAt && <span className="text-xs text-muted-foreground">· {t("edited")}</span>}
          {comment.viaAgent && (
            <span className="inline-flex items-center gap-1 rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground">
              <Bot className="size-3" />
              {tc("agent")}
            </span>
          )}
          <div className="ml-auto flex items-center gap-0.5">
            {canComment && !editing && (
              <>
                <EmojiPickerPopover onSelect={(emoji) => onToggleReaction(comment.id, emoji)} align="end" side="top">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label={t("addReaction")}
                    title={t("addReaction")}
                  >
                    <SmilePlus className="size-3.5" />
                  </Button>
                </EmojiPickerPopover>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => onReply(comment)}
                  className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                >
                  <Reply className="size-3.5" />
                  {t("reply")}
                </Button>
              </>
            )}
            {(comment.canEdit || comment.canDelete) && !editing && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                    aria-label={tc("actions")}
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {comment.canEdit && (
                    <DropdownMenuItem
                      onSelect={() => {
                        setValue(comment.body);
                        setEditing(true);
                      }}
                    >
                      <Pencil />
                      {tc("edit")}
                    </DropdownMenuItem>
                  )}
                  {comment.canDelete && (
                    <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                      <Trash2 />
                      {tc("delete")}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
        {editing ? (
          <div className="mt-2">
            <CommentRichInput
              value={value}
              onChange={setValue}
              onSubmit={save}
              projectKey={projectKey}
              users={allUsers}
              placeholder={t("placeholder")}
              autoFocus
              footerRight={
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => (setEditing(false), setValue(comment.body))}>
                    {tc("cancel")}
                  </Button>
                  <Button size="sm" onClick={save} disabled={pending || !value.trim()}>
                    {pending && <Loader2 className="animate-spin" />}
                    {tc("save")}
                  </Button>
                </div>
              }
            />
          </div>
        ) : (
          <div className="mt-1 space-y-1.5">
            {comment.parentPreview && (
              comment.parentPreview.deleted ? (
                <div className="flex items-center gap-1.5 rounded-md border border-dashed px-2.5 py-1 text-xs text-muted-foreground">
                  <CornerDownRight className="size-3 shrink-0" aria-hidden="true" />
                  <span>{t("parentDeleted")}</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onJump(comment.parentPreview!.id)}
                  className="flex w-full items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/80"
                >
                  <CornerDownRight className="size-3 shrink-0 text-primary" aria-hidden="true" />
                  <span className="shrink-0 font-medium text-foreground">
                    {comment.parentPreview.authorName ?? "—"}:
                  </span>
                  <span className="min-w-0 flex-1 truncate">{comment.parentPreview.excerpt}</span>
                </button>
              )
            )}
            <div className="rounded-lg rounded-tl-sm bg-muted/50 px-3 py-2 text-sm leading-relaxed">
              <RichCommentBody body={comment.body} users={allUsers} currentUsername={me.username} />
            </div>
            {comment.reactions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {comment.reactions.map((r) => (
                  <button
                    key={r.emoji}
                    type="button"
                    disabled={!canComment}
                    onClick={() => canComment && onToggleReaction(comment.id, r.emoji)}
                    title={r.users.map((u) => u.displayName).join(", ")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors",
                      r.reactedByMe
                        ? "border-primary/40 bg-primary/10 font-medium text-primary"
                        : "border-border bg-background hover:bg-muted/70",
                      !canComment && "cursor-default",
                    )}
                  >
                    <span>{r.emoji}</span>
                    <span className="tabular">{r.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteConfirm")}</AlertDialogTitle>
            <AlertDialogDescription className="sr-only">{t("deleteConfirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void remove();
              }}
            >
              {deleting && <Loader2 className="animate-spin" />}
              {deleting ? tc("deleting") : tc("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
