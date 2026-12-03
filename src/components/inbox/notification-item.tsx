"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  ArrowRightLeft,
  AtSign,
  Check,
  ClipboardCheck,
  Eye,
  FileText,
  Mail,
  MessageSquare,
  Reply,
  UserCheck,
  UserX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { RelativeTime } from "@/components/date-label";
import { UserAvatar } from "@/components/user-avatar";
import type { NotificationDTO } from "@/server/services/notifications";
import { cn } from "@/lib/utils";

const ICONS = {
  task_assigned: AtSign,
  task_review: Eye,
  task_commented: MessageSquare,
  comment_mentioned: AtSign,
  comment_replied: Reply,
  task_follow_up: ClipboardCheck,
  handoff_received: ArrowRightLeft,
  handoff_accepted: UserCheck,
  handoff_rejected: UserX,
  doc_updated: FileText,
} as const;

export function notificationHref(n: NotificationDTO) {
  if (n.entityType === "doc") return `/docs/${n.entityId}`;
  const key = n.data.taskKey;
  if (!key) return "/inbox";
  if (n.type.startsWith("handoff_")) return `/tasks/${key}?tab=handoffs`;
  if (n.type === "task_commented" || n.type === "comment_mentioned" || n.type === "comment_replied") {
    const cid = n.data.commentId;
    return cid ? `/tasks/${key}?tab=comments#comment-${cid}` : `/tasks/${key}?tab=comments`;
  }
  return `/tasks/${key}`;
}

export function NotificationItem({
  item,
  onOpen,
  onToggleRead,
  compact,
}: {
  item: NotificationDTO;
  onOpen?: (n: NotificationDTO) => void;
  onToggleRead?: (n: NotificationDTO) => void;
  compact?: boolean;
}) {
  const t = useTranslations("inbox.types");
  const ti = useTranslations("inbox");
  const Icon = ICONS[item.type] ?? FileText;
  const unread = !item.readAt;
  const subject = item.entityType === "doc" ? null : (item.data.title as string | undefined);
  const hasExcerpt =
    (item.type === "task_commented" ||
      item.type === "comment_mentioned" ||
      item.type === "comment_replied" ||
      item.type === "task_follow_up") &&
    item.data.excerpt;

  const content = (
    <>
      <span className="relative mt-0.5 shrink-0">
        <UserAvatar user={item.actor} size="md" />
        <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full border-2 border-popover bg-muted text-muted-foreground">
          <Icon className="size-2.5" aria-hidden="true" />
        </span>
      </span>
      <span className="min-w-0 flex-1 text-sm leading-snug break-words">
        <span className="font-medium">{item.actor?.displayName ?? "—"}</span>{" "}
        <span className="text-foreground/85">
          {t(item.type, { key: String(item.data.taskKey ?? ""), title: String(item.data.title ?? "") })}
        </span>
        {item.targetDeleted && (
          <span className="ml-1.5 inline-flex items-center rounded border border-border bg-muted px-1.5 py-0.5 align-middle text-[10px] font-medium text-muted-foreground">
            {ti("targetDeleted")}
          </span>
        )}
        {subject && <span className="mt-0.5 block truncate text-muted-foreground">{subject}</span>}
        {hasExcerpt && (
          <span className="mt-1 block rounded-md bg-muted/60 px-2 py-1 text-xs text-muted-foreground">
            <span className={cn("break-words", compact ? "line-clamp-1" : "line-clamp-2")}>
              {String(item.data.excerpt)}
            </span>
          </span>
        )}
        <RelativeTime date={item.createdAt} className="mt-1 block text-xs text-muted-foreground" />
      </span>
      {unread && <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-hidden />}
    </>
  );

  const rowClass = cn(
    "group flex min-w-0 flex-1 items-start gap-3 overflow-hidden rounded-lg px-3 py-2.5 text-left transition-colors",
    item.targetDeleted ? "cursor-default opacity-65" : "hover:bg-muted/70",
    unread && "bg-accent/40",
    compact && "py-2",
  );

  const primaryNode = item.targetDeleted ? (
    <button type="button" onClick={() => onOpen?.(item)} className={rowClass}>
      {content}
    </button>
  ) : (
    <Link href={notificationHref(item)} onClick={() => onOpen?.(item)} className={rowClass}>
      {content}
    </Link>
  );

  if (!onToggleRead || compact) {
    return primaryNode;
  }

  return (
    <div className="group/row flex items-center gap-1 pr-1.5">
      {primaryNode}
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={() => onToggleRead(item)}
        title={unread ? ti("markRead") : ti("markUnread")}
        aria-label={unread ? ti("markRead") : ti("markUnread")}
        className="shrink-0 opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100"
      >
        {unread ? <Check className="size-3.5" /> : <Mail className="size-3.5 text-muted-foreground" />}
      </Button>
    </div>
  );
}
