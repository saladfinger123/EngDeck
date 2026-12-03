"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PriorityIcon, StatusIcon, TypeIcon } from "@/components/task-badges";
import { useAppData } from "@/components/app-data";
import { metaLabel } from "@/lib/labels";
import { cn } from "@/lib/utils";

const NONE = "__none__";

type Props = {
  kind: "status" | "type" | "priority";
  value: number | null | undefined;
  onChange: (id: number | null) => void;
  allowNone?: boolean;
  disabled?: boolean;
  className?: string;
  id?: string;
  size?: "sm" | "default";
};

/** Select for statuses, types or priorities with their icons. */
export function MetaSelect({ kind, value, onChange, allowNone, disabled, className, id, size }: Props) {
  const t = useTranslations();
  const { meta } = useAppData();
  const items = kind === "status" ? meta.statuses : kind === "type" ? meta.types : meta.priorities;
  return (
    <Select
      value={value == null ? (allowNone ? NONE : undefined) : String(value)}
      onValueChange={(v) => onChange(v === NONE ? null : Number(v))}
      disabled={disabled}
    >
      <SelectTrigger id={id} size={size} className={cn("w-full", className)}>
        <SelectValue placeholder={t("common.selectPlaceholder")} />
      </SelectTrigger>
      <SelectContent>
        {allowNone && <SelectItem value={NONE}>{t("common.none")}</SelectItem>}
        {items.map((item) => (
          <SelectItem key={item.id} value={String(item.id)}>
            {kind === "status" && <StatusIcon status={item as (typeof meta.statuses)[number]} />}
            {kind === "type" && <TypeIcon type={item} />}
            {kind === "priority" && <PriorityIcon priority={item as (typeof meta.priorities)[number]} />}
            <span className="min-w-0 truncate">{metaLabel(t, kind, item)}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
