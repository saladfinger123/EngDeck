"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Bot, Loader2, MessageSquare, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { useAppData } from "@/components/app-data";
import { RelativeTime } from "@/components/date-label";
import { EmptyState } from "@/components/empty-state";
import { UserAvatar } from "@/components/user-avatar";
import type { CommentDTO } from "@/server/services/comments";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";

export function Comments({ taskKey, comments, canComment }: { taskKey: string; comments: CommentDTO[]; canComment: boolean }) {
  const t = useTranslations("comments");
  const { me } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);

  async function submit() {
    const v = body.trim();
    if (!v) return;
    setPending(true);
    try {
      await api(`/tasks/${taskKey}/comments`, { body: { body: v } });
      setBody("");
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-6">
      {comments.length === 0 ? (
        <EmptyState compact icon={MessageSquare} description={t("empty")} />
      ) : (
        <ol className="space-y-5">
          {comments.map((c) => (
            <CommentItem key={c.id} comment={c} />
          ))}
        </ol>
      )}
      {canComment && (
        <div className="flex gap-3">
          <UserAvatar user={me} size="md" />
          <div className="flex-1 space-y-2">
            <Textarea
              value={body}
              rows={3}
              aria-label={t("placeholder")}
              onChange={(e) => setBody(e.target.value)}
              placeholder={t("placeholder")}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void submit();
                }
              }}
            />
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{t("shortcut")}</span>
              <Button size="sm" onClick={submit} disabled={pending || !body.trim()}>
                {pending && <Loader2 className="animate-spin" />}
                {t("submit")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CommentItem({ comment }: { comment: CommentDTO }) {
  const t = useTranslations("comments");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(comment.body);
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function save() {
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
    <li className="group flex gap-3">
      <UserAvatar user={comment.author} size="md" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-sm">
          <span className="font-medium">{comment.author?.displayName ?? "—"}</span>
          <RelativeTime date={comment.createdAt} className="text-xs text-muted-foreground" />
          {comment.editedAt && <span className="text-xs text-muted-foreground">· {t("edited")}</span>}
          {comment.viaAgent && (
            <span className="inline-flex items-center gap-1 rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground">
              <Bot className="size-3" />
              {tc("agent")}
            </span>
          )}
          {(comment.canEdit || comment.canDelete) && !editing && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-xs" className="ml-auto opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100" aria-label={tc("actions")}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {comment.canEdit && (
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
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
        {editing ? (
          <div className="mt-2 space-y-2">
            <Textarea autoFocus rows={3} aria-label={tc("edit")} value={value} onChange={(e) => setValue(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => (setEditing(false), setValue(comment.body))}>
                {tc("cancel")}
              </Button>
              <Button size="sm" onClick={save} disabled={pending || !value.trim()}>
                {tc("save")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-1 rounded-lg rounded-tl-sm bg-muted/50 px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap">{comment.body}</div>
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
    </li>
  );
}
