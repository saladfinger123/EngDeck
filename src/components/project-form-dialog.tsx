"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Check, Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { useAppData } from "@/components/app-data";
import { UserAvatar } from "@/components/user-avatar";
import { UserPicker } from "@/components/user-picker";
import { ApiClientError, api } from "@/lib/api-client";
import { PROJECT_COLORS } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

function suggestKey(name: string) {
  const words = name.match(/[A-Za-z][A-Za-z0-9]*/g);
  if (!words) return "";
  const key = words.length > 1 ? words.map((w) => w[0]).join("") : words[0].slice(0, 4);
  return key.toUpperCase().slice(0, 10);
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {PROJECT_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          aria-label={c}
          aria-pressed={value === c}
          className={cn(
            "flex size-7 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition",
            value === c && "ring-2 ring-ring",
          )}
          style={{ backgroundColor: c }}
        >
          {value === c && <Check className="size-3.5 text-white" />}
        </button>
      ))}
    </div>
  );
}

export function ProjectFormDialog({ trigger }: { trigger: React.ReactNode }) {
  const t = useTranslations("projects.form");
  const tc = useTranslations("common");
  const { users, me } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [keyTouched, setKeyTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  const blank = {
    name: "",
    key: "",
    description: "",
    color: PROJECT_COLORS[0],
    ownerId: me.id as number | null,
    startDate: "",
    endDate: "",
    memberIds: [] as number[],
  };
  const [form, setForm] = useState(blank);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const isAdmin = me.role === "super_admin";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs = {
      name: !form.name.trim(),
      key: !/^[A-Za-z][A-Za-z0-9]{1,9}$/.test(form.key),
      endDate: !!form.startDate && !!form.endDate && form.startDate > form.endDate,
    };
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) return;
    setPending(true);
    try {
      const project = await api<{ key: string }>("/projects", {
        body: {
          name: form.name.trim(),
          key: form.key,
          description: form.description.trim() || null,
          color: form.color,
          ownerId: isAdmin ? (form.ownerId ?? me.id) : undefined,
          startDate: form.startDate || null,
          endDate: form.endDate || null,
          memberIds: form.memberIds,
        },
      });
      toast.success(t("created", { key: project.key }));
      setOpen(false);
      setForm(blank);
      setKeyTouched(false);
      router.push(`/projects/${project.key}`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "conflict") setErrors((x) => ({ ...x, key: true }));
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  const selectedMembers = users.filter((u) => form.memberIds.includes(u.id));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("createTitle")}</DialogTitle>
          <DialogDescription>{t("createDescription")}</DialogDescription>
        </DialogHeader>
        <form id="project-form" onSubmit={submit} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <div className="grid gap-2">
              <Label htmlFor="pf-name">{t("name")}</Label>
              <Input
                id="pf-name"
                autoFocus
                value={form.name}
                aria-invalid={errors.name}
                placeholder={t("namePlaceholder")}
                onChange={(e) => {
                  const name = e.target.value;
                  setForm((f) => ({ ...f, name, key: keyTouched ? f.key : suggestKey(name) }));
                }}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pf-key">{t("key")}</Label>
              <Input
                id="pf-key"
                value={form.key}
                aria-invalid={errors.key}
                maxLength={10}
                className="font-mono uppercase"
                onChange={(e) => {
                  setKeyTouched(true);
                  set("key", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
                }}
              />
            </div>
          </div>
          <p className={cn("-mt-2 text-xs", errors.key ? "text-destructive" : "text-muted-foreground")}>{t("keyHint")}</p>
          <div className="grid gap-2">
            <Label htmlFor="pf-desc">{t("description")}</Label>
            <Textarea
              id="pf-desc"
              rows={3}
              value={form.description}
              placeholder={t("descriptionPlaceholder")}
              onChange={(e) => set("description", e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label>{t("color")}</Label>
            <ColorPicker value={form.color} onChange={(c) => set("color", c)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {isAdmin && (
              <div className="grid gap-2">
                <Label>{t("owner")}</Label>
                <UserPicker users={users} value={form.ownerId} onChange={(v) => set("ownerId", v)} allowNone={false} />
              </div>
            )}
            <div className={cn("grid gap-2", !isAdmin && "sm:col-span-2")}>
              <Label>{t("members")}</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" className="w-full justify-start gap-2 px-2.5 font-normal">
                    <Users className="size-4 text-muted-foreground" />
                    {selectedMembers.length ? (
                      <span className="flex -space-x-1.5">
                        {selectedMembers.slice(0, 6).map((u) => (
                          <UserAvatar key={u.id} user={u} size="xs" className="ring-2 ring-background" />
                        ))}
                        {selectedMembers.length > 6 && <span className="pl-3 text-xs">+{selectedMembers.length - 6}</span>}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">{tc("selectPlaceholder")}</span>
                    )}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-64 p-0" align="start">
                  <Command>
                    <CommandInput placeholder={tc("searchPlaceholder")} />
                    <CommandList>
                      <CommandEmpty>{tc("noResults")}</CommandEmpty>
                      <CommandGroup>
                        {users
                          .filter((u) => u.id !== me.id)
                          .map((u) => {
                            const on = form.memberIds.includes(u.id);
                            return (
                              <CommandItem
                                key={u.id}
                                value={`${u.displayName} ${u.username}`}
                                onSelect={() =>
                                  set("memberIds", on ? form.memberIds.filter((id) => id !== u.id) : [...form.memberIds, u.id])
                                }
                              >
                                <UserAvatar user={u} size="xs" />
                                <span className="flex-1 truncate">{u.displayName}</span>
                                {on && <Check className="size-4" />}
                              </CommandItem>
                            );
                          })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pf-start">{t("startDate")}</Label>
              <Input id="pf-start" type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pf-end">{t("endDate")}</Label>
              <Input
                id="pf-end"
                type="date"
                value={form.endDate}
                aria-invalid={errors.endDate}
                onChange={(e) => set("endDate", e.target.value)}
              />
            </div>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="project-form" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            {pending ? tc("creating") : tc("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
