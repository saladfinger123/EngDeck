"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowRight, CornerDownLeft, FileText, FolderKanban, Loader2, Search } from "lucide-react";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/task-badges";
import type { SearchResults } from "@/server/services/search";
import { api, ApiClientError } from "@/lib/api-client";

const KEY_RE = /^[A-Za-z][A-Za-z0-9]*-\d+$/;
type SearchOutcome =
  | { q: string; kind: "success"; data: SearchResults }
  | { q: string; kind: "error"; unauthorized: boolean };

/** Top-bar search: opens a command palette (also on Ctrl/⌘ + K) across tasks, projects and docs. */
export function GlobalSearch() {
  const t = useTranslations("topbar");
  const ts = useTranslations("search");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);
  const [attempt, setAttempt] = useState(0);
  const query = q.trim();
  const current = outcome?.q === query ? outcome : null;
  const loading = !!query && !current;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!query) return;
    const ctrl = new AbortController();
    const id = window.setTimeout(() => {
      api<SearchResults>(`/search?q=${encodeURIComponent(query)}&limit=6`, { signal: ctrl.signal })
        .then((data) => {
          if (!ctrl.signal.aborted) setOutcome({ q: query, kind: "success", data });
        })
        .catch((err: unknown) => {
          if (!ctrl.signal.aborted) {
            setOutcome({ q: query, kind: "error", unauthorized: err instanceof ApiClientError && err.status === 401 });
          }
        });
    }, 180);
    return () => {
      window.clearTimeout(id);
      ctrl.abort();
    };
  }, [query, attempt]);

  function go(href: string) {
    setOpen(false);
    setQ("");
    router.push(href);
  }

  const data = current?.kind === "success" ? current.data : null;
  const isKey = KEY_RE.test(query);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 min-w-0 flex-1 items-center gap-2 sm:max-w-sm rounded-lg bg-muted/70 px-2.5 text-left text-sm text-muted-foreground transition-colors hover:bg-muted"
        aria-label={t("searchShort")}
      >
        <Search className="size-4 shrink-0" />
        <span className="flex-1 truncate">{t("search")}</span>
        <kbd className="hidden rounded border bg-background px-1.5 font-mono text-[10px] sm:inline">Ctrl K</kbd>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen} title={ts("title")} description={ts("hint")} className="sm:max-w-xl">
        <Command shouldFilter={false}>
          <CommandInput
            ref={inputRef}
            value={q}
            onValueChange={(value) => {
              setQ(value);
              if (value.trim() !== query) setOutcome(null);
            }}
            placeholder={ts("placeholder")}
            onKeyDown={(e) => {
              if (e.key === "Enter" && isKey) {
                e.preventDefault();
                go(`/tasks/${query.toUpperCase()}`);
              }
            }}
          />
          <CommandList className="max-h-[min(28rem,60vh)]">
            {!query && <p className="px-3 py-6 text-center text-sm text-muted-foreground">{ts("hint")}</p>}
            {query && loading && !data && (
              <div className="flex justify-center py-6">
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              </div>
            )}
            {current?.kind === "error" && (
              <div role="alert" className="space-y-3 px-3 py-5 text-center text-sm">
                <p>{current.unauthorized ? ts("sessionExpired") : ts("loadFailed")}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (current.unauthorized) {
                      go("/login");
                    } else {
                      setOutcome(null);
                      setAttempt((n) => n + 1);
                    }
                  }}
                >
                  {current.unauthorized ? ts("signIn") : ts("retry")}
                </Button>
              </div>
            )}
            {data && <CommandEmpty>{ts("empty", { q: query })}</CommandEmpty>}
            {isKey && (
              <CommandGroup>
                <CommandItem value={`jump-${query}`} onSelect={() => go(`/tasks/${query.toUpperCase()}`)}>
                  <CornerDownLeft />
                  {ts("jumpTo", { key: query.toUpperCase() })}
                </CommandItem>
              </CommandGroup>
            )}
            {data && data.tasks.length > 0 && (
              <CommandGroup heading={ts("tasks")}>
                {data.tasks.map((task) => (
                  <CommandItem key={task.id} value={`task-${task.id}`} onSelect={() => go(`/tasks/${task.key}`)}>
                    <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{task.key}</span>
                    <span className="flex-1 truncate">{task.title}</span>
                    <StatusBadge status={task.status} className="shrink-0" />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {data && data.projects.length > 0 && (
              <CommandGroup heading={ts("projects")}>
                {data.projects.map((p) => (
                  <CommandItem key={p.id} value={`project-${p.id}`} onSelect={() => go(`/projects/${p.key}`)}>
                    <FolderKanban style={{ color: p.color ?? undefined }} />
                    <span className="flex-1 truncate">{p.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{p.key}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {data && data.docs.length > 0 && (
              <CommandGroup heading={ts("docs")}>
                {data.docs.map((d) => (
                  <CommandItem key={d.id} value={`doc-${d.id}`} onSelect={() => go(`/docs/${d.id}`)}>
                    <FileText />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{d.title}</span>
                      {d.excerpt && <span className="block truncate text-xs text-muted-foreground">{d.excerpt}</span>}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {query && (
              <>
                <CommandSeparator />
                <CommandGroup>
                  <CommandItem value="see-all" onSelect={() => go(`/search?q=${encodeURIComponent(query)}`)}>
                    <ArrowRight />
                    {ts("seeAll", { q: query })}
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
