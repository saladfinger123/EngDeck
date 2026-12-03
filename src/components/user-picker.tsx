"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronsUpDown, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { UserAvatar } from "@/components/user-avatar";
import { cn } from "@/lib/utils";

type U = { id: number; username: string; displayName: string; avatarColor: string | null };

export function UserPicker({
  users,
  value,
  onChange,
  placeholder,
  allowNone = true,
  disabled,
  className,
  variant = "outline",
  id,
}: {
  users: U[];
  value: number | null | undefined;
  onChange: (id: number | null) => void;
  placeholder?: string;
  allowNone?: boolean;
  disabled?: boolean;
  className?: string;
  variant?: "outline" | "ghost";
  id?: string;
}) {
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);
  const selected = users.find((u) => u.id === value) ?? null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant={variant}
          disabled={disabled}
          role="combobox"
          aria-expanded={open}
          className={cn("w-full min-w-0 justify-between gap-2 overflow-hidden px-2.5 font-normal", className)}
        >
          <span className="flex min-w-0 items-center gap-2">
            {selected ? (
              <>
                <UserAvatar user={selected} size="xs" />
                <span className="truncate">{selected.displayName}</span>
              </>
            ) : (
              <span className="truncate text-muted-foreground">{placeholder ?? t("unassigned")}</span>
            )}
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={t("searchPlaceholder")} />
          <CommandList>
            <CommandEmpty>{t("noResults")}</CommandEmpty>
            <CommandGroup>
              {allowNone && (
                <CommandItem
                  value="__none__"
                  onSelect={() => {
                    onChange(null);
                    setOpen(false);
                  }}
                >
                  <UserX className="size-4 text-muted-foreground" />
                  <span className="flex-1">{t("unassigned")}</span>
                  {value == null && <Check className="size-4" />}
                </CommandItem>
              )}
              {users.map((u) => (
                <CommandItem
                  key={u.id}
                  value={`${u.displayName} ${u.username}`}
                  onSelect={() => {
                    onChange(u.id);
                    setOpen(false);
                  }}
                >
                  <UserAvatar user={u} size="xs" />
                  <span className="flex-1 truncate">{u.displayName}</span>
                  <span className="text-xs text-muted-foreground">@{u.username}</span>
                  {u.id === value && <Check className="size-4" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
