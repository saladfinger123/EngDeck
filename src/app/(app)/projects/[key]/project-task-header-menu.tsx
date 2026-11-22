"use client";

import { useState } from "react";
import { ChevronDown, RotateCcw, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { HeaderOption } from "./task-header-filters";

type Props = {
  column: string;
  options: HeaderOption[];
  selected: string[];
  onToggle: (value: string) => void;
  onClear: () => void;
};

export function ProjectTaskHeaderMenu({ column, options, selected, onToggle, onClear }: Props) {
  const t = useTranslations();
  const [search, setSearch] = useState("");
  const shown = options.filter((option) =>
    (option.label || t("tasks.table.emptyValue")).toLocaleLowerCase().includes(search.toLocaleLowerCase()));

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("tasks.table.filterColumn", { column })}
          className={"absolute inset-y-0 end-6 flex w-6 items-center justify-center rounded-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring " + (selected.length ? "text-primary" : "text-muted-foreground")}
        >
          <ChevronDown aria-hidden className="size-3.5" />
          {selected.length > 0 && <span aria-hidden className="absolute bottom-1 size-1 rounded-full bg-primary" />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} className="w-72 max-w-[calc(100vw-24px)] gap-2 overscroll-contain p-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="truncate font-medium">{column}</span>
          {selected.length > 0 && (
            <button type="button" onClick={onClear} className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
              <RotateCcw aria-hidden className="size-3" />{t("tasks.table.clearFilter")}
            </button>
          )}
        </div>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            aria-label={t("tasks.table.searchOptions")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-9 w-full rounded-md border border-input bg-background ps-8 pe-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            placeholder={t("tasks.table.searchOptions")}
          />
        </div>
        <div className="max-h-64 overflow-y-auto overscroll-contain">
          {shown.length ? shown.map((option) => (
            <label key={option.value} className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 hover:bg-muted">
              <input type="checkbox" checked={selected.includes(option.value)} onChange={() => onToggle(option.value)} className="size-4 shrink-0 accent-primary" />
              <span className="min-w-0 flex-1 truncate" title={option.label || t("tasks.table.emptyValue")}>{option.label || t("tasks.table.emptyValue")}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{option.count}</span>
            </label>
          )) : <p className="px-2 py-3 text-xs text-muted-foreground">{t("tasks.table.noOptions")}</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
