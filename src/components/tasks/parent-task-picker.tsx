"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronsUpDown, CornerLeftUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

export type ParentTaskRef = { id: number; key: string; title: string };

type TaskSearchResponse = {
  items: { id: number; key: string; title: string }[];
};

export function ParentTaskPicker({
  projectKeyOrId,
  value,
  excludeTaskId,
  disabled,
  allowClear = true,
  onChange,
  placeholder,
  triggerLabel,
  variant = "outline",
  className,
  id,
}: {
  projectKeyOrId: string | number | null | undefined;
  value: ParentTaskRef | null;
  excludeTaskId?: number;
  disabled?: boolean;
  allowClear?: boolean;
  onChange: (parent: ParentTaskRef | null) => void;
  placeholder?: string;
  triggerLabel?: string;
  variant?: "outline" | "ghost";
  className?: string;
  id?: string;
}) {
  const tr = useTranslations("relations");
  const tf = useTranslations("tasks.fields");
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<ParentTaskRef[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !projectKeyOrId) return;
    let active = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      const sp = new URLSearchParams({
        project: String(projectKeyOrId),
        scope: "all",
        state: "all",
        pageSize: "60",
        sort: "key",
        order: "asc",
      });
      if (q.trim()) sp.set("q", q.trim());
      api<TaskSearchResponse>(`/tasks?${sp}`, { signal: ctrl.signal })
        .then((res) => {
          if (!active) return;
          setItems(
            res.items
              .filter((t) => t.id !== excludeTaskId)
              .map((t) => ({ id: t.id, key: t.key, title: t.title })),
          );
        })
        .catch(() => undefined)
        .finally(() => {
          if (active) setLoading(false);
        });
    }, q.trim() ? 180 : 0);

    return () => {
      active = false;
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [open, projectKeyOrId, q, excludeTaskId]);

  const label = triggerLabel ?? (value ? `${value.key} ${value.title}` : (placeholder ?? tf("parentPlaceholder")));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant={variant}
          size="sm"
          role="combobox"
          aria-expanded={open}
          disabled={disabled || !projectKeyOrId}
          className={cn(
            "h-8 w-full justify-between gap-1.5 px-2.5 font-normal",
            variant === "ghost" && "h-7 border-transparent px-2 shadow-none hover:bg-muted dark:bg-transparent",
            !value && "text-muted-foreground",
            className,
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {value && <CornerLeftUp className="size-3.5 shrink-0 text-muted-foreground" />}
            <span className="truncate">{label}</span>
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <Command shouldFilter={false}>
          <CommandInput value={q} onValueChange={setQ} placeholder={tr("searchParent")} />
          <CommandList>
            {allowClear && value && (
              <CommandGroup>
                <CommandItem
                  value="__clear__"
                  onSelect={() => {
                    onChange(null);
                    setOpen(false);
                  }}
                >
                  <X className="size-3.5 text-muted-foreground" />
                  <span>{tr("clearParent")}</span>
                </CommandItem>
              </CommandGroup>
            )}
            <CommandEmpty>{loading ? "..." : tr("noDependencies")}</CommandEmpty>
            <CommandGroup>
              {items.map((item) => (
                <CommandItem
                  key={item.id}
                  value={`${item.key} ${item.title}`}
                  onSelect={() => {
                    onChange(item);
                    setOpen(false);
                  }}
                >
                  <Check className={cn("size-3.5 shrink-0", value?.id === item.id ? "opacity-100" : "opacity-0")} />
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">{item.key}</span>
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
