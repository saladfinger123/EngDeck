"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowRight, CornerDownLeft, FileText, FolderKanban, Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/task-badges";
import type { SearchResults } from "@/server/services/search";
import { api, ApiClientError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const KEY_RE = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

type SearchOutcome =
  | { q: string; kind: "success"; data: SearchResults }
  | { q: string; kind: "error"; unauthorized: boolean };

/** Top-bar inline search: typing searches immediately in a dropdown without opening a modal. */
export function GlobalSearch() {
  const t = useTranslations("topbar");
  const ts = useTranslations("search");
  const tc = useTranslations("common");
  const router = useRouter();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [q, setQ] = useState("");
  const [focused, setFocused] = useState(false);
  const [isMac, setIsMac] = useState(false);
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [activeIndex, setActiveIndex] = useState(-1);

  const query = q.trim();
  const isKey = KEY_RE.test(query);
  const current = outcome?.q === query ? outcome : null;
  const data = current?.kind === "success" ? current.data : null;
  const loading = !!query && !current;
  const showDropdown = focused && query.length > 0;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const platform = navigator.platform || navigator.userAgent;
      if (/Mac|iPod|iPhone|iPad/i.test(platform)) setIsMac(true);
    });
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setFocused(true);
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  useEffect(() => {
    if (!query) return;
    const ctrl = new AbortController();
    const id = window.setTimeout(() => {
      api<SearchResults>(`/search?q=${encodeURIComponent(query)}&limit=6`, { signal: ctrl.signal })
        .then((res) => {
          if (!ctrl.signal.aborted) {
            setOutcome({ q: query, kind: "success", data: res });
            setActiveIndex(-1);
          }
        })
        .catch((err: unknown) => {
          if (!ctrl.signal.aborted) {
            setOutcome({
              q: query,
              kind: "error",
              unauthorized: err instanceof ApiClientError && err.status === 401,
            });
            setActiveIndex(-1);
          }
        });
    }, 180);
    return () => {
      ctrl.abort();
      window.clearTimeout(id);
    };
  }, [query, attempt]);

  const flatItems = useMemo(() => {
    const list: Array<{ id: string; href: string }> = [];
    if (isKey) list.push({ id: "jump", href: `/tasks/${query.toUpperCase()}` });
    if (data) {
      for (const task of data.tasks) list.push({ id: `task-${task.id}`, href: `/tasks/${task.key}` });
      for (const p of data.projects) list.push({ id: `project-${p.id}`, href: `/projects/${p.key}` });
      for (const d of data.docs) list.push({ id: `doc-${d.id}`, href: `/docs/${d.id}` });
    }
    if (query) list.push({ id: "see-all", href: `/search?q=${encodeURIComponent(query)}` });
    return list;
  }, [isKey, data, query]);

  const indexById = useMemo(() => new Map(flatItems.map((item, idx) => [item.id, idx])), [flatItems]);

  function go(href: string) {
    setFocused(false);
    inputRef.current?.blur();
    router.push(href);
  }

  function clear() {
    setQ("");
    setOutcome(null);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }

  const hasResults = Boolean(data && (data.tasks.length || data.projects.length || data.docs.length));

  return (
    <div
      ref={containerRef}
      className="relative min-w-0 flex-1 transition-[max-width] duration-150 sm:max-w-sm sm:focus-within:max-w-md"
    >
      <Search
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-label={t("searchShort")}
        aria-expanded={showDropdown}
        aria-controls={showDropdown ? listboxId : undefined}
        aria-activedescendant={
          showDropdown && activeIndex >= 0 && flatItems[activeIndex]
            ? `${listboxId}-${flatItems[activeIndex].id}`
            : undefined
        }
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        value={q}
        placeholder={t("search")}
        onFocus={() => setFocused(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setActiveIndex(-1);
          if (!focused) setFocused(true);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === "ArrowDown" && showDropdown && flatItems.length) {
            e.preventDefault();
            setActiveIndex((i) => (i + 1) % flatItems.length);
            return;
          }
          if (e.key === "ArrowUp" && showDropdown && flatItems.length) {
            e.preventDefault();
            setActiveIndex((i) => (i <= 0 ? flatItems.length - 1 : i - 1));
            return;
          }
          if (e.key === "Escape") {
            if (showDropdown) {
              e.preventDefault();
              setFocused(false);
            } else if (q) {
              e.preventDefault();
              clear();
            }
            return;
          }
          if (e.key === "Enter" && query) {
            e.preventDefault();
            if (activeIndex >= 0 && flatItems[activeIndex]) {
              go(flatItems[activeIndex].href);
            } else if (isKey) {
              go(`/tasks/${query.toUpperCase()}`);
            } else {
              go(`/search?q=${encodeURIComponent(query)}`);
            }
          }
        }}
        className="h-8 w-full rounded-lg border border-transparent bg-muted/70 pr-14 pl-8 text-sm text-foreground transition-colors outline-none placeholder:text-muted-foreground hover:bg-muted focus-visible:border-ring focus-visible:bg-background focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-search-cancel-button]:hidden"
      />
      <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
        {loading && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />}
        {q ? (
          <button
            type="button"
            onClick={clear}
            aria-label={t("clearSearch")}
            className="flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted-foreground/15 hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : (
          <kbd className="pointer-events-none hidden rounded border bg-background px-1.5 font-mono text-[10px] text-muted-foreground sm:inline">
            {isMac ? "⌘K" : "Ctrl K"}
          </kbd>
        )}
      </div>

      {showDropdown && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ts("title")}
          className="absolute top-full left-0 z-50 mt-1.5 max-h-[min(28rem,calc(100dvh-5rem))] w-[max(100%,min(28rem,calc(100vw-1.5rem)))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg"
        >
          {loading && !data && (
            <div role="status" className="flex justify-center py-6">
              <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
              <span className="sr-only">{tc("loading")}</span>
            </div>
          )}
          {current?.kind === "error" && (
            <div role="alert" className="space-y-2.5 px-3 py-4 text-center text-sm">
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
          {isKey && (
            <div className="mb-1">
              <button
                id={`${listboxId}-jump`}
                role="option"
                type="button"
                aria-selected={activeIndex === indexById.get("jump")}
                onMouseEnter={() => setActiveIndex(indexById.get("jump") ?? -1)}
                onClick={() => go(`/tasks/${query.toUpperCase()}`)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors",
                  activeIndex === indexById.get("jump") ? "bg-accent text-accent-foreground" : "hover:bg-muted/70",
                )}
              >
                <CornerDownLeft className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{ts("jumpTo", { key: query.toUpperCase() })}</span>
              </button>
            </div>
          )}
          {data && !hasResults && !isKey && (
            <p className="px-3 py-5 text-center text-sm text-muted-foreground">{ts("empty", { q: query })}</p>
          )}
          {data && data.tasks.length > 0 && (
            <div className="py-1">
              <p className="px-2.5 pb-1 text-[11px] font-medium text-muted-foreground">{ts("tasks")}</p>
              {data.tasks.map((task) => {
                const idx = indexById.get(`task-${task.id}`) ?? -1;
                return (
                  <button
                    key={task.id}
                    id={`${listboxId}-task-${task.id}`}
                    role="option"
                    type="button"
                    aria-selected={activeIndex === idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => go(`/tasks/${task.key}`)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors",
                      activeIndex === idx ? "bg-accent text-accent-foreground" : "hover:bg-muted/70",
                    )}
                  >
                    <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{task.key}</span>
                    <span className="min-w-0 flex-1 truncate">{task.title}</span>
                    <StatusBadge status={task.status} className="shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
          {data && data.projects.length > 0 && (
            <div className="py-1">
              <p className="px-2.5 pb-1 text-[11px] font-medium text-muted-foreground">{ts("projects")}</p>
              {data.projects.map((p) => {
                const idx = indexById.get(`project-${p.id}`) ?? -1;
                return (
                  <button
                    key={p.id}
                    id={`${listboxId}-project-${p.id}`}
                    role="option"
                    type="button"
                    aria-selected={activeIndex === idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => go(`/projects/${p.key}`)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors",
                      activeIndex === idx ? "bg-accent text-accent-foreground" : "hover:bg-muted/70",
                    )}
                  >
                    <FolderKanban className="size-4 shrink-0" style={{ color: p.color ?? undefined }} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">{p.key}</span>
                  </button>
                );
              })}
            </div>
          )}
          {data && data.docs.length > 0 && (
            <div className="py-1">
              <p className="px-2.5 pb-1 text-[11px] font-medium text-muted-foreground">{ts("docs")}</p>
              {data.docs.map((d) => {
                const idx = indexById.get(`doc-${d.id}`) ?? -1;
                return (
                  <button
                    key={d.id}
                    id={`${listboxId}-doc-${d.id}`}
                    role="option"
                    type="button"
                    aria-selected={activeIndex === idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => go(`/docs/${d.id}`)}
                    className={cn(
                      "flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors",
                      activeIndex === idx ? "bg-accent text-accent-foreground" : "hover:bg-muted/70",
                    )}
                  >
                    <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{d.title}</span>
                      {d.excerpt && <span className="block truncate text-xs text-muted-foreground">{d.excerpt}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="mt-1 border-t pt-1">
            <button
              id={`${listboxId}-see-all`}
              role="option"
              type="button"
              aria-selected={activeIndex === indexById.get("see-all")}
              onMouseEnter={() => setActiveIndex(indexById.get("see-all") ?? -1)}
              onClick={() => go(`/search?q=${encodeURIComponent(query)}`)}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-medium text-primary transition-colors",
                activeIndex === indexById.get("see-all") ? "bg-accent" : "hover:bg-muted/70",
              )}
            >
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{ts("seeAll", { q: query })}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
