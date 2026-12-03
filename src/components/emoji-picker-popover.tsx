"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export const QUICK_REACTION_EMOJIS = ["👍", "✅", "👀", "❤️", "🚀", "🎉"] as const;

const EMOJI_GROUPS = [
  {
    key: "frequent",
    emojis: ["👍", "✅", "👀", "❤️", "🚀", "🎉", "😄", "🙏", "🔥", "💡", "⚠️", "❌", "⏳", "📌", "👏", "🤝"],
  },
  {
    key: "status",
    emojis: ["🟢", "🟡", "🔴", "🔵", "✨", "⚡", "🛠️", "🔧", "📋", "📎", "📝", "🔍", "📈", "🏁", "💬", "🔔"],
  },
  {
    key: "gestures",
    emojis: ["👌", "✌️", "🤞", "💪", "🫡", "🙌", "🤔", "😅", "😊", "🥳", "😎", "🤩", "😮", "😢", "💯", "🆕"],
  },
] as const;

export function EmojiPickerPopover({
  children,
  onSelect,
  align = "start",
  side = "top",
  open: controlledOpen,
  onOpenChange,
}: {
  children: React.ReactNode;
  onSelect: (emoji: string) => void;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom" | "left" | "right";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = useTranslations("comments.emojiGroups");
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  };
  const [groupIdx, setGroupIdx] = useState(0);
  const activeGroup = EMOJI_GROUPS[groupIdx] ?? EMOJI_GROUPS[0];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} side={side} collisionPadding={8} className="w-64 gap-2 p-2">
        <div className="flex items-center gap-1 border-b pb-1.5">
          {EMOJI_GROUPS.map((g, idx) => (
            <button
              key={g.key}
              type="button"
              onClick={() => setGroupIdx(idx)}
              className={cn(
                "rounded-md px-2 py-0.5 text-xs font-medium transition-colors",
                idx === groupIdx ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {t(g.key)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-8 gap-1">
          {activeGroup.emojis.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onSelect(emoji);
                setOpen(false);
              }}
              className="flex size-7 items-center justify-center rounded-md text-base transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={emoji}
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
