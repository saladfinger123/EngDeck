"use client";

import { Fragment, useMemo } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { parseCommentTokens } from "@/lib/comment-tokens";
import { cn } from "@/lib/utils";

type MentionUser = { id?: number; username: string; displayName: string };

export function RichCommentBody({
  body,
  users = [],
  currentUsername,
  inverted = false,
  className,
}: {
  body: string;
  users?: MentionUser[];
  currentUsername?: string;
  inverted?: boolean;
  className?: string;
}) {
  const userMap = useMemo(() => {
    const map = new Map<string, MentionUser>();
    for (const u of users) {
      map.set(u.username.toLowerCase(), u);
    }
    return map;
  }, [users]);

  const tokens = useMemo(() => parseCommentTokens(body), [body]);

  return (
    <span className={cn("whitespace-pre-wrap break-words", className)}>
      {tokens.map((tok, i) => {
        if (tok.kind === "text") {
          return <Fragment key={i}>{tok.value}</Fragment>;
        }
        if (tok.kind === "mention") {
          const matched = userMap.get(tok.username.toLowerCase());
          const isMe = currentUsername && tok.username.toLowerCase() === currentUsername.toLowerCase();
          return (
            <span
              key={i}
              title={`@${matched?.username ?? tok.username}`}
              className={cn(
                "inline-flex items-center rounded px-1 py-px text-[0.92em] font-medium",
                inverted
                  ? "bg-primary-foreground/20 text-primary-foreground"
                  : isMe
                    ? "bg-primary/15 text-primary ring-1 ring-primary/30"
                    : "bg-primary/10 text-primary",
              )}
            >
              @{matched?.displayName ?? tok.username}
            </span>
          );
        }
        return (
          <Link
            key={i}
            href={`/tasks/${tok.key}`}
            className={cn(
              "inline-flex max-w-full items-center gap-0.5 rounded border px-1.5 py-px align-baseline text-xs font-medium transition-colors",
              inverted
                ? "border-primary-foreground/30 bg-primary-foreground/15 text-primary-foreground hover:bg-primary-foreground/25"
                : "border-primary/25 bg-primary/8 text-primary hover:bg-primary/15",
            )}
          >
            <span className="truncate">{tok.label}</span>
            <ArrowUpRight className="size-3 shrink-0 opacity-75" aria-hidden="true" />
          </Link>
        );
      })}
    </span>
  );
}
