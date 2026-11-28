"use client";

import { useRef, useState } from "react";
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
import { ProjectAppearancePicker } from "@/components/project-badge";
import { UserAvatar } from "@/components/user-avatar";
import { UserPicker } from "@/components/user-picker";
import { ApiClientError, api } from "@/lib/api-client";
import { PROJECT_COLORS } from "@/lib/labels";
import { pickNextProjectColor, type ProjectIconKey } from "@/lib/project-appearance";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

function suggestKey(name: string) {
  const words = name.match(/[A-Za-z][A-Za-z0-9]*/g);
  if (!words) return "";
  const key = words.length > 1 ? words.map((w) => w[0]).join("") : words[0].slice(0, 4);
  return key.toUpperCase().slice(0, 10);
}

export function ColorPicker({
  value,
  onChange,
  ariaLabelledBy,
}: {
  value: string;
  onChange: (c: string) => void;
  ariaLabelledBy?: string;
}) {
  return (
    <div role="group" aria-labelledby={ariaLabelledBy} className="flex flex-wrap gap-2">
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
  const te = useTranslations("errors");
  const tcf = useTranslations("customFields");
  const { users, me, projects } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const nameRef = useRef<HTMLInputElement>(null);
  const keyRef = useRef<HTMLInputElement>(null);
  const endDateRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [keyTouched, setKeyTouched] = useState(false);
  const [touched, setTouched] = useState<{ name?: boolean; key?: boolean; endDate?: boolean }>({});
  const [submitted, setSubmitted] = useState(false);
  const [keyConflict, setKeyConflict] = useState(false);
  const makeBlank = () => ({
    name: "",
    key: "",
    description: "",
    color: pickNextProjectColor(projects.map((p) => p.color), PROJECT_COLORS),
    icon: null as ProjectIconKey | null,
    ownerId: me.id as number | null,
    startDate: "",
    endDate: "",
    memberIds: [] as number[],
  });
  const [form, setForm] = useState(makeBlank);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const isAdmin = me.role === "super_admin";

  const nameInvalid = !form.name.trim();
  const keyInvalid = !/^[A-Za-z][A-Za-z0-9]{1,9}$/.test(form.key);
  const endDateInvalid = !!form.startDate && !!form.endDate && form.startDate > form.endDate;
  const showNameErr = (touched.name || submitted) && nameInvalid;
  const showKeyErr = keyConflict || ((touched.key || submitted) && keyInvalid);
  const showEndDateErr = (touched.endDate || submitted) && endDateInvalid;

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen && !form.name && !form.key) {
      setForm((f) => ({
        ...f,
        color: pickNextProjectColor(projects.map((p) => p.color), PROJECT_COLORS),
      }));
    }
    if (!nextOpen) {
      setTouched({});
      setSubmitted(false);
      setKeyConflict(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (nameInvalid) {
      nameRef.current?.focus();
      return;
    }
    if (keyInvalid) {
      keyRef.current?.focus();
      return;
    }
    if (endDateInvalid) {
      endDateRef.current?.focus();
      return;
    }
    setPending(true);
    try {
      const project = await api<{ key: string }>("/projects", {
        body: {
          name: form.name.trim(),
          key: form.key,
          description: form.description.trim() || null,
          color: form.color,
          icon: form.icon,
          ownerId: isAdmin ? (form.ownerId ?? me.id) : undefined,
          startDate: form.startDate || null,
          endDate: form.endDate || null,
          memberIds: form.memberIds,
        },
      });
      toast.success(t("created", { key: project.key }));
      handleOpenChange(false);
      setForm(makeBlank());
      setKeyTouched(false);
      router.push(`/projects/${project.key}`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "conflict") {
        setKeyConflict(true);
        keyRef.current?.focus();
      }
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  const selectedMembers = users.filter((u) => form.memberIds.includes(u.id));

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("createTitle")}</DialogTitle>
          <DialogDescription>{t("createDescription")}</DialogDescription>
        </DialogHeader>
        <form id="project-form" onSubmit={submit} noValidate className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <div className="grid gap-2">
              <Label htmlFor="pf-name">{t("name")}</Label>
              <Input
                ref={nameRef}
                id="pf-name"
                autoFocus
                value={form.name}
                aria-invalid={showNameErr ? true : false}
                aria-describedby={showNameErr ? "pf-name-error" : undefined}
                placeholder={t("namePlaceholder")}
                onBlur={() => setTouched((x) => ({ ...x, name: true }))}
                onChange={(e) => {
                  const name = e.target.value;
                  setKeyConflict(false);
                  setForm((f) => ({ ...f, name, key: keyTouched ? f.key : suggestKey(name) }));
                }}
              />
              {showNameErr && (
                <p id="pf-name-error" className="text-xs text-destructive">
                  {tcf("requiredMissing", { name: t("name") })}
                </p>
              )}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pf-key">{t("key")}</Label>
              <Input
                ref={keyRef}
                id="pf-key"
                value={form.key}
                aria-invalid={showKeyErr ? true : false}
                aria-describedby={keyConflict ? "pf-key-error pf-key-hint" : "pf-key-hint"}
                maxLength={10}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="none"
                className="font-mono uppercase"
                onBlur={() => setTouched((x) => ({ ...x, key: true }))}
                onChange={(e) => {
                  setKeyTouched(true);
                  setKeyConflict(false);
                  set("key", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
                }}
              />
            </div>
          </div>
          <p id="pf-key-hint" className={cn("-mt-2 text-xs", showKeyErr ? "text-destructive" : "text-muted-foreground")}>{t("keyHint")}</p>
          {keyConflict && (
            <p id="pf-key-error" className="-mt-2 text-xs text-destructive">
              {te("conflict")}
            </p>
          )}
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
            <span id="pf-color-label" data-slot="label" className="flex items-center gap-2 text-sm leading-none font-medium select-none">
              {t("appearance")}
            </span>
            <ProjectAppearancePicker
              projectKey={form.key || "PJ"}
              projectName={form.name.trim() || undefined}
              value={{ color: form.color, icon: form.icon }}
              onChange={(next) => setForm((f) => ({ ...f, color: next.color, icon: next.icon }))}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {isAdmin && (
              <div className="grid gap-2">
                <Label htmlFor="pf-owner">{t("owner")}</Label>
                <UserPicker id="pf-owner" users={users} value={form.ownerId} onChange={(v) => set("ownerId", v)} allowNone={false} />
              </div>
            )}
            <div className={cn("grid gap-2", !isAdmin && "sm:col-span-2")}>
              <Label htmlFor="pf-members">{t("members")}</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button id="pf-members" type="button" variant="outline" className="w-full justify-start gap-2 px-2.5 font-normal">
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
              <Input id="pf-start" type="date" value={form.startDate} onBlur={() => setTouched((x) => ({ ...x, endDate: true }))} onChange={(e) => set("startDate", e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pf-end">{t("endDate")}</Label>
              <Input
                ref={endDateRef}
                id="pf-end"
                type="date"
                value={form.endDate}
                aria-invalid={showEndDateErr ? true : false}
                aria-describedby={showEndDateErr ? "pf-end-error" : undefined}
                onBlur={() => setTouched((x) => ({ ...x, endDate: true }))}
                onChange={(e) => set("endDate", e.target.value)}
              />
              {showEndDateErr && (
                <p id="pf-end-error" className="text-xs text-destructive">
                  {te("validation")}
                </p>
              )}
            </div>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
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
