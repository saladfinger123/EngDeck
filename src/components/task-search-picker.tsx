"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { StatusIcon } from "@/components/task-badges";
import type { TaskDTO } from "@/server/services/tasks";
import { api } from "@/lib/api-client";

/** Popover that searches tasks via the API and returns the picked one. */
export function TaskSearchPicker({
  children,
  onPick,
  exclude = [],
  project,
  open: controlledOpen,
  onOpenChange,
}: {
  children: React.ReactNode;
  onPick: (task: TaskDTO) => void;
  exclude?: number[];
  project?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = useTranslations();
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  };
  const [q, setQ] = useState("");
  const [items, setItems] = useState<TaskDTO[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const id = setTimeout(() => {
      setLoading(true);
      const qs = new URLSearchParams({ scope: "all", state: "all", pageSize: "20", sort: "updated" });
      if (q.trim()) qs.set("q", q.trim());
      if (project) qs.set("project", project);
      api<{ items: TaskDTO[] } | TaskDTO[]>(`/tasks?${qs}`, { signal: ctrl.signal })
        .then((res) => setItems(Array.isArray(res) ? res : res.items))
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }, 200);
    return () => {
      clearTimeout(id);
      ctrl.abort();
    };
  }, [open, q, project]);

  const shown = items.filter((i) => !exclude.includes(i.id));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-[min(24rem,calc(100vw-2rem))] p-0" align="start" collisionPadding={8}>
        <Command shouldFilter={false}>
          <CommandInput value={q} onValueChange={setQ} placeholder={t("relations.searchTask")} />
          <CommandList>
            {loading && !shown.length ? (
              <div className="flex justify-center py-6">
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <CommandEmpty>{t("common.noResults")}</CommandEmpty>
            )}
            <CommandGroup>
              {shown.map((task) => (
                <CommandItem
                  key={task.id}
                  value={String(task.id)}
                  onSelect={() => {
                    onPick(task);
                    setOpen(false);
                    setQ("");
                  }}
                >
                  <StatusIcon status={task.status} />
                  <span className="shrink-0 whitespace-nowrap font-mono text-xs text-muted-foreground">{task.key}</span>
                  <span className="min-w-0 flex-1 truncate">{task.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
