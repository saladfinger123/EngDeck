"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Building2, Check, ChevronsUpDown, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { ExternalPartyDTO } from "@/server/services/external-parties";

export function ExternalPartyPicker({
  id,
  projectId,
  value,
  waitingOn,
  onChange,
  disabled,
  placeholder,
  variant = "outline",
  className,
}: {
  id?: string;
  projectId?: number | null;
  value: number | null | undefined;
  waitingOn?: string | null;
  onChange: (next: { externalPartyId: number | null; waitingOn: string | null }) => void;
  disabled?: boolean;
  placeholder?: string;
  variant?: "outline" | "ghost";
  className?: string;
}) {
  const t = useTranslations("externalParties.picker");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [parties, setParties] = useState<ExternalPartyDTO[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [customText, setCustomText] = useState(waitingOn ?? "");
  const scopeKey = projectId ? String(projectId) : "all";
  const loading = loadedKey !== scopeKey;

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    const qs = projectId ? `?projectId=${projectId}&includeGlobal=true` : "?includeGlobal=true";
    api<ExternalPartyDTO[]>(`/external-parties${qs}`, { signal: ctrl.signal })
      .then((list) => {
        if (active) {
          setParties(list);
          setLoadedKey(scopeKey);
        }
      })
      .catch(() => {
        if (active && !ctrl.signal.aborted) setLoadedKey(scopeKey);
      });
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [projectId, scopeKey]);

  const selected = useMemo(
    () => (value != null ? parties.find((p) => p.id === value) ?? null : null),
    [parties, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return parties;
    return parties.filter((p) =>
      `${p.shortCode ?? ""} ${p.name} ${p.company ?? ""} ${p.contactName ?? ""}`.toLowerCase().includes(q),
    );
  }, [parties, query]);

  const displayLabel = selected
    ? selected.shortCode
      ? `${selected.shortCode} · ${selected.name}`
      : selected.name
    : waitingOn?.trim() || null;

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) {
          setQuery("");
          setCustomText(waitingOn ?? "");
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant={variant}
          disabled={disabled}
          role="combobox"
          aria-expanded={open}
          className={cn(
            "w-full justify-between gap-2 px-2.5 font-normal",
            variant === "ghost" && "border-transparent shadow-none hover:bg-muted",
            !displayLabel && "text-muted-foreground",
            className,
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <Building2 className="size-3.5 shrink-0 opacity-70" />
            <span className="truncate">{displayLabel ?? placeholder ?? t("placeholder")}</span>
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2">
        <div className="space-y-2">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            className="h-8 text-xs"
            autoFocus
          />

          <div className="max-h-52 overflow-y-auto overscroll-contain space-y-0.5">
            {loading && parties.length === 0 ? (
              <p className="px-2 py-3 text-center text-xs text-muted-foreground">{tc("loading")}</p>
            ) : filtered.length === 0 ? (
              <p className="px-2 py-3 text-center text-xs text-muted-foreground">{t("empty")}</p>
            ) : (
              filtered.map((p) => {
                const isSelected = value === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onChange({
                        externalPartyId: p.id,
                        waitingOn: p.shortCode || p.name,
                      });
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-start text-xs transition-colors hover:bg-muted",
                      isSelected && "bg-primary/10 text-primary",
                    )}
                  >
                    <Check className={cn("mt-0.5 size-3.5 shrink-0", isSelected ? "opacity-100" : "opacity-0")} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {p.shortCode && (
                          <span className="shrink-0 rounded border bg-muted px-1 py-0.2 font-mono text-[10px] font-medium text-foreground">
                            {p.shortCode}
                          </span>
                        )}
                        <span className="truncate font-medium text-foreground">{p.name}</span>
                        {p.projectId === null && (
                          <span className="ms-auto shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground">
                            {t("orgBadge")}
                          </span>
                        )}
                      </div>
                      {(p.company || p.contactName) && (
                        <p className="truncate text-[11px] text-muted-foreground">
                          {[p.company, p.contactName].filter(Boolean).join(" · ")}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t pt-2 space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">{t("customLabel")}</p>
            <div className="flex items-center gap-1.5">
              <Input
                value={customText}
                maxLength={200}
                onChange={(e) => setCustomText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const trimmed = customText.trim();
                    onChange({ externalPartyId: null, waitingOn: trimmed || null });
                    setOpen(false);
                  }
                }}
                placeholder={t("customPlaceholder")}
                className="h-7 text-xs"
              />
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={() => {
                  const trimmed = customText.trim();
                  onChange({ externalPartyId: null, waitingOn: trimmed || null });
                  setOpen(false);
                }}
              >
                <Plus className="size-3" />
                {t("applyCustom")}
              </Button>
            </div>
          </div>

          {(value != null || Boolean(waitingOn?.trim())) && (
            <div className="border-t pt-1.5">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="w-full justify-center gap-1 text-muted-foreground"
                onClick={() => {
                  onChange({ externalPartyId: null, waitingOn: null });
                  setOpen(false);
                }}
              >
                <X className="size-3" />
                {t("clear")}
              </Button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
