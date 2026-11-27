"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowRightLeft, AtSign, ClipboardCheck, Eye, FileText, MessageSquare, UserCheck, UserX } from "lucide-react";
import { RelativeTime } from "@/components/date-label";
import { UserAvatar } from "@/components/user-avatar";
import type { NotificationDTO } from "@/server/services/notifications";
import { cn } from "@/lib/utils";

const ICONS = {
  task_assigned: AtSign,
  task_review: Eye,
  task_commented: MessageSquare,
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
  return n.type.startsWith("handoff_") ? `/tasks/${key}?tab=handoffs` : `/tasks/${key}`;
}

export function NotificationItem({
  item,
  onOpen,
  compact,
}: {
  item: NotificationDTO;
  onOpen?: (n: NotificationDTO) => void;
  compact?: boolean;
}) {
  const t = useTranslations("inbox.types");
  const ti = useTranslations("inbox");
  const Icon = ICONS[item.type] ?? FileText;
  const unread = !item.readAt;
  const subject = item.entityType === "doc" ? null : (item.data.title as string | undefined);
  const body = (
    <>
      <span className="relative mt-0.5 shrink-0">
        <UserAvatar user={item.actor} size="md" />
        <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full border-2 border-popover bg-muted text-muted-foreground">
          <Icon className="size-2.5" aria-hidden="true" />
        </span>
      </span>
      <span className="min-w-0 flex-1 text-sm leading-snug">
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
        {(item.type === "task_commented" || item.type === "task_follow_up") && item.data.excerpt && (
          <span className={cn("mt-1 block rounded-md bg-muted/60 px-2 py-1 text-xs text-muted-foreground", compact ? "line-clamp-1" : "line-clamp-2")}>
            {String(item.data.excerpt)}
          </span>
        )}
        <RelativeTime date={item.createdAt} className="mt-1 block text-xs text-muted-foreground" />
      </span>
      {unread && <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-hidden />}
    </>
  );
  const rowClass = cn(
    "group flex w-full gap-3 rounded-lg px-3 py-2.5 text-left transition-colors",
    item.targetDeleted ? "cursor-default opacity-65" : "hover:bg-muted/70",
    unread && "bg-accent/40",
    compact && "py-2",
  );
  if (item.targetDeleted) {
    return (
      <button type="button" onClick={() => onOpen?.(item)} className={rowClass}>
        {body}
      </button>
    );
  }
  return (
    <Link href={notificationHref(item)} onClick={() => onOpen?.(item)} className={rowClass}>
      {body}
    </Link>
  );
}
