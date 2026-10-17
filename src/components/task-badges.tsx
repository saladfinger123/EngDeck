"use client";

import { useTranslations } from "next-intl";
import { CheckSquare, Circle, CircleDashed, CircleDot, CircleCheck, CircleSlash, Eye, MessageSquare, Wrench, HardHat, Package, CircleHelp, ClipboardCheck, Ellipsis } from "lucide-react";
import { cn } from "@/lib/utils";
import { metaLabel } from "@/lib/labels";

type Meta = { key: string; name: string; color: string; isSystem: boolean };
type StatusMeta = Meta & { category: string };

const statusIcons: Record<string, typeof Circle> = {
  todo: CircleDashed,
  in_progress: CircleDot,
  review: Eye,
  done: CircleCheck,
  cancelled: CircleSlash,
};

export function StatusIcon({ status, className }: { status: StatusMeta; className?: string }) {
  const Icon = statusIcons[status.category] ?? Circle;
  return <Icon className={cn("size-3.5 shrink-0", className)} style={{ color: status.color }} />;
}

export function StatusBadge({ status, className }: { status: StatusMeta; className?: string }) {
  const t = useTranslations();
  return (
    <span
      className={cn("specimen-plate h-6 gap-1.5 whitespace-nowrap", className)}
      style={{ color: status.color, borderColor: `${status.color}55`, backgroundColor: `${status.color}14` }}
    >
      <StatusIcon status={status} />
      <span className="text-foreground/90">{metaLabel(t, "status", status)}</span>
    </span>
  );
}

const typeIcons: Record<string, typeof Circle> = {
  coordination: MessageSquare,
  technical_issue: Wrench,
  site_issue: HardHat,
  procurement_vendor: Package,
  decision: CircleHelp,
  meeting_action: ClipboardCheck,
  other: Ellipsis,
};

export function TypeIcon({ type, className }: { type: Meta | null; className?: string }) {
  if (!type) return null;
  const Icon = typeIcons[type.key] ?? CheckSquare;
  return <Icon className={cn("size-3.5 shrink-0", className)} style={{ color: type.color }} />;
}

export function TypeLabel({ type }: { type: Meta | null }) {
  const t = useTranslations();
  if (!type) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <TypeIcon type={type} />
      {metaLabel(t, "type", type)}
    </span>
  );
}

/** Signal-bar style priority indicator. */
export function PriorityIcon({ priority, className }: { priority: (Meta & { level: number }) | null; className?: string }) {
  if (!priority) return <span className={cn("inline-block w-3.5", className)} />;
  if (priority.level >= 4) {
    return (
      <span
        className={cn("inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] text-[10px] font-bold text-white", className)}
        style={{ backgroundColor: priority.color }}
      >
        !
      </span>
    );
  }
  return (
    <span className={cn("inline-flex h-3.5 w-3.5 shrink-0 items-end gap-[2px]", className)}>
      {[1, 2, 3].map((bar) => (
        <span
          key={bar}
          className="w-[3px] rounded-[1px]"
          style={{
            height: `${bar * 33}%`,
            backgroundColor: bar <= priority.level ? priority.color : "color-mix(in oklch, currentColor 20%, transparent)",
          }}
        />
      ))}
    </span>
  );
}

export function PriorityLabel({ priority }: { priority: (Meta & { level: number }) | null }) {
  const t = useTranslations();
  if (!priority) return <span className="text-muted-foreground">{t("common.none")}</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <PriorityIcon priority={priority} />
      {metaLabel(t, "priority", priority)}
    </span>
  );
}
