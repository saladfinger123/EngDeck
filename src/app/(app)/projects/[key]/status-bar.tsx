"use client";

import { useTranslations } from "next-intl";
import { metaLabel } from "@/lib/labels";

type Segment = { id: number; key: string; name: string; color: string; isSystem: boolean; count: number };

export function StatusBar({ segments, total }: { segments: Segment[]; total: number }) {
  const t = useTranslations();
  return (
    <div className="mt-4 space-y-3">
      <div className="flex h-2.5 overflow-hidden rounded-full bg-muted forced-colors:border forced-colors:border-[CanvasText]">
        {total > 0 &&
          segments
            .filter((s) => s.count > 0)
            .map((s) => (
              <div
                key={s.id}
                className="transition-[width] duration-[var(--vx-duration-enter)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none"
                style={{ width: `${(s.count / total) * 100}%`, backgroundColor: s.color }}
                title={`${s.count}`}
              />
            ))}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
        {segments.map((s) => (
          <li key={s.id} className="flex items-center gap-1.5 text-muted-foreground">
            <span aria-hidden="true" className="size-2 rounded-full forced-colors:border forced-colors:border-[CanvasText]" style={{ backgroundColor: s.color }} />
            {metaLabel(t, "status", s)}
            <span className="font-medium text-foreground tabular">{s.count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
