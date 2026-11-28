"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RelativeTime } from "@/components/date-label";
import { EmptyState } from "@/components/empty-state";
import { UserAvatar } from "@/components/user-avatar";
import { flattenDepartmentTree } from "@/lib/department-tree";
import { hasUserDeleteImpact, matchesDeleteConfirmation, type UserDeleteImpact } from "@/lib/user-delete";
import { buildInviteMessage, generateTemporaryPassword } from "@/lib/user-invite";
import type { DepartmentDTO } from "@/server/services/departments";
import type { UserDTO } from "@/server/services/users";
import { ApiClientError, api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { useUrlState } from "../../tasks/use-url-state";
import { ImportUsersButton } from "./import-users-dialog";

const NONE = "__none__";

type Props = {
  users: UserDTO[];
  departments: DepartmentDTO[];
  meId: number;
  status: "active" | "inactive" | "all";
  appOrigin: string;
};

function resolveOrigin(fallback: string): string {
  if (typeof window !== "undefined" && window.location?.origin) return window.location.origin;
  return fallback;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below when clipboard API is blocked.
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function UsersManager({ users, departments, meId, status, appOrigin }: Props) {
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const { params, update, pending } = useUrlState();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [editing, setEditing] = useState<UserDTO | "new" | null>(null);
  const [resetting, setResetting] = useState<UserDTO | null>(null);
  const [inviting, setInviting] = useState<UserDTO | null>(null);
  const [deleting, setDeleting] = useState<UserDTO | null>(null);

  useEffect(() => {
    if (q === (params.get("q") ?? "")) return;
    const id = setTimeout(() => update({ q: q.trim() || null }), 300);
    return () => clearTimeout(id);
  }, [q, params, update]);

  async function toggleActive(u: UserDTO) {
    if (u.isActive && !window.confirm(t("deactivateConfirm", { name: u.displayName }))) return;
    try {
      await api(`/users/${u.id}`, { method: "PATCH", body: { isActive: !u.isActive } });
      toast.success(u.isActive ? t("deactivated") : t("activated"));
      router.refresh();
    } catch (err) {
      apiError.show(err);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="inline-flex shrink-0 rounded-lg bg-muted p-0.5">
          {(["active", "inactive", "all"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => update({ status: s === "active" ? null : s })}
              className={cn(
                "rounded-md px-3 py-1 text-sm transition-colors",
                status === s ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(s === "active" ? "filterActive" : s === "inactive" ? "filterInactive" : "filterAll")}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:max-w-xs">
          {pending ? (
            <Loader2 className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : (
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          )}
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchPlaceholder")} className="h-8 pl-8" />
        </div>
        <Select value={params.get("department") ?? NONE} onValueChange={(v) => update({ department: v === NONE ? null : v })}>
          <SelectTrigger size="sm" className="h-8 sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>
              {t("columns.department")}: {tc("all")}
            </SelectItem>
            {flattenDepartmentTree(departments).map((d) => (
              <SelectItem key={d.id} value={String(d.id)}>
                {d.path}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex gap-2 sm:ml-auto">
          <ImportUsersButton />
          <Button className="flex-1 sm:flex-none" onClick={() => setEditing("new")}>
            <UserPlus />
            {t("new")}
          </Button>
        </div>
      </div>

      {users.length === 0 ? (
        <EmptyState icon={Users} description={t("empty")} />
      ) : (
        <div className={cn("overflow-hidden rounded-xl border bg-card transition-opacity", pending && "opacity-60")}>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">{t("columns.name")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("columns.department")}</TableHead>
                <TableHead className="hidden sm:table-cell">{t("columns.role")}</TableHead>
                <TableHead className="hidden lg:table-cell">{t("columns.status")}</TableHead>
                <TableHead className="hidden lg:table-cell">{t("columns.lastLogin")}</TableHead>
                <TableHead className="w-12 pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id} className={cn(!u.isActive && "opacity-60")}>
                  <TableCell className="pl-4">
                    <div className="flex items-center gap-3">
                      <UserAvatar user={u} size="md" />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{u.displayName}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          @{u.username}
                          {u.title && ` · ${u.title}`}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{u.departmentName ?? "—"}</TableCell>
                  <TableCell className="hidden sm:table-cell">
                    {u.role === "super_admin" ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                        <ShieldCheck className="size-3" />
                        {t("roles.super_admin")}
                      </span>
                    ) : (
                      <span className="text-sm text-muted-foreground">{t("roles.employee")}</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    <span className="inline-flex items-center gap-1.5 text-sm">
                      <span className={cn("size-1.5 rounded-full", u.isActive ? "bg-success" : "bg-muted-foreground")} />
                      {u.isActive ? t("active") : t("inactive")}
                    </span>
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                    {u.lastLoginAt ? <RelativeTime date={u.lastLoginAt} /> : t("never")}
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={tc("actions")}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setEditing(u)}>
                          <Pencil />
                          {tc("edit")}
                        </DropdownMenuItem>
                        {u.isActive && u.id !== meId && (
                          <DropdownMenuItem onSelect={() => setInviting(u)}>
                            <Send />
                            {t("invite.action")}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onSelect={() => setResetting(u)}>
                          <KeyRound />
                          {t("resetPassword")}
                        </DropdownMenuItem>
                        {u.id !== meId && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant={u.isActive ? "destructive" : "default"} onSelect={() => toggleActive(u)}>
                              {u.isActive ? <UserX /> : <UserCheck />}
                              {u.isActive ? t("deactivate") : t("activate")}
                            </DropdownMenuItem>
                            {!u.isActive && (
                              <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(u)}>
                                <Trash2 />
                                {t("delete.action")}
                              </DropdownMenuItem>
                            )}
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {editing && (
        <UserDialog
          user={editing === "new" ? null : editing}
          departments={departments}
          isSelf={editing !== "new" && editing.id === meId}
          appOrigin={appOrigin}
          onClose={() => setEditing(null)}
        />
      )}
      {resetting && <ResetPasswordDialog user={resetting} appOrigin={appOrigin} onClose={() => setResetting(null)} />}
      {inviting && <InviteUserDialog user={inviting} appOrigin={appOrigin} onClose={() => setInviting(null)} />}
      {deleting && <DeleteUserDialog key={deleting.id} user={deleting} onClose={() => setDeleting(null)} />}
    </div>
  );
}

function PasswordInputWithGenerator({
  id,
  value,
  onChange,
  invalid,
  autoFocus,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  autoFocus?: boolean;
}) {
  const t = useTranslations("users");
  const [visible, setVisible] = useState(false);

  return (
    <div className="flex items-center gap-2">
      <div className="relative flex-1">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          autoFocus={autoFocus}
          autoComplete="new-password"
          value={value}
          aria-invalid={invalid}
          onChange={(e) => onChange(e.target.value)}
          className="pr-9 font-mono text-sm"
        />
        <button
          type="button"
          aria-label={visible ? t("hidePassword") : t("showPassword")}
          title={visible ? t("hidePassword") : t("showPassword")}
          onClick={() => setVisible((v) => !v)}
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          onChange(generateTemporaryPassword(12));
          setVisible(true);
        }}
      >
        <RefreshCw className="size-3.5" />
        {t("generatePassword")}
      </Button>
    </div>
  );
}

function InviteCard({
  message,
  copyLabel,
  copiedLabel,
  variant = "default",
}: {
  message: string;
  copyLabel: string;
  copiedLabel: string;
  variant?: "default" | "outline";
}) {
  const t = useTranslations("users");
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const ok = await copyText(message);
    if (ok) {
      setCopied(true);
      toast.success(t("invite.copiedToast"));
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error(t("invite.copyFailed"));
    }
  }

  return (
    <div className="space-y-2.5">
      <pre className="whitespace-pre-wrap break-all rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed text-foreground">
        {message}
      </pre>
      <Button type="button" variant={variant} className="w-full" onClick={() => void handleCopy()}>
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        {copied ? copiedLabel : copyLabel}
      </Button>
    </div>
  );
}

function UserDialog({
  user,
  departments,
  isSelf,
  appOrigin,
  onClose,
}: {
  user: UserDTO | null;
  departments: DepartmentDTO[];
  isSelf: boolean;
  appOrigin: string;
  onClose: () => void;
}) {
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const apiError = useApiError();
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  const [createdInvite, setCreatedInvite] = useState<{ displayName: string; username: string; password: string } | null>(null);
  const initialForm = () => ({
    displayName: user?.displayName ?? "",
    username: user?.username ?? "",
    password: "",
    email: user?.email ?? "",
    title: user?.title ?? "",
    phone: user?.phone ?? "",
    role: user?.role ?? ("employee" as "employee" | "super_admin"),
    departmentId: user?.departmentId ?? null,
  });
  const [form, setForm] = useState(initialForm);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs = {
      displayName: !form.displayName.trim(),
      username: !user && !/^[a-zA-Z0-9_.-]{2,64}$/.test(form.username),
      password: !user && form.password.length < 6,
      email: !!form.email && !/^\S+@\S+\.\S+$/.test(form.email),
    };
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) return;
    setPending(true);
    const common = {
      displayName: form.displayName.trim(),
      email: form.email.trim() || null,
      title: form.title.trim() || null,
      phone: form.phone.trim() || null,
      role: form.role,
      departmentId: form.departmentId,
    };
    try {
      if (user) {
        await api(`/users/${user.id}`, { method: "PATCH", body: common });
        toast.success(t("form.updated"));
        onClose();
        router.refresh();
      } else {
        const username = form.username.trim();
        await api("/users", { body: { ...common, username, password: form.password } });
        toast.success(t("form.created"));
        setCreatedInvite({ displayName: common.displayName, username, password: form.password });
        router.refresh();
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "conflict") setErrors((x) => ({ ...x, username: true }));
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  if (createdInvite) {
    const message = buildInviteMessage({
      displayName: createdInvite.displayName,
      username: createdInvite.username,
      password: createdInvite.password,
      origin: resolveOrigin(appOrigin),
      locale,
    });
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("invite.createdTitle")}</DialogTitle>
            <DialogDescription>{t("invite.createdDesc", { name: createdInvite.displayName, username: createdInvite.username })}</DialogDescription>
          </DialogHeader>
          <InviteCard message={message} copyLabel={t("invite.copyButton")} copiedLabel={t("invite.copiedButton")} />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCreatedInvite(null);
                setErrors({});
                setForm(initialForm());
              }}
            >
              {t("createAnother")}
            </Button>
            <Button type="button" onClick={onClose}>
              {t("done")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{user ? t("form.editTitle") : t("form.createTitle")}</DialogTitle>
          {user && <DialogDescription>@{user.username}</DialogDescription>}
        </DialogHeader>
        <form id="user-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="uf-name">{t("form.displayName")}</Label>
            <Input id="uf-name" autoFocus value={form.displayName} aria-invalid={errors.displayName} onChange={(e) => set("displayName", e.target.value)} />
          </div>
          {!user && (
            <div className="grid gap-2">
              <Label htmlFor="uf-username">{t("form.username")}</Label>
              <Input id="uf-username" value={form.username} aria-invalid={errors.username} autoComplete="off" onChange={(e) => set("username", e.target.value)} />
            </div>
          )}
          {!user && (
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="uf-password">{t("form.password")}</Label>
              <PasswordInputWithGenerator
                id="uf-password"
                value={form.password}
                invalid={errors.password}
                onChange={(v) => set("password", v)}
              />
            </div>
          )}
          <div className="grid gap-2">
            <Label htmlFor="uf-email">{t("form.email")}</Label>
            <Input id="uf-email" type="email" value={form.email} aria-invalid={errors.email} onChange={(e) => set("email", e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="uf-phone">{t("form.phone")}</Label>
            <Input id="uf-phone" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="uf-title">{t("form.title")}</Label>
            <Input id="uf-title" value={form.title} onChange={(e) => set("title", e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label>{t("form.department")}</Label>
            <Select value={form.departmentId ? String(form.departmentId) : NONE} onValueChange={(v) => set("departmentId", v === NONE ? null : Number(v))}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("form.noDepartment")}</SelectItem>
                {flattenDepartmentTree(departments).map((d) => (
                  <SelectItem key={d.id} value={String(d.id)}>
                    {d.path}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label>{t("form.role")}</Label>
            <Select value={form.role} onValueChange={(v) => set("role", v as typeof form.role)} disabled={isSelf}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="employee">{t("roles.employee")}</SelectItem>
                <SelectItem value="super_admin">{t("roles.super_admin")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="user-form" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            {user ? tc("save") : tc("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ user, appOrigin, onClose }: { user: UserDTO; appOrigin: string; onClose: () => void }) {
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const locale = useLocale();
  const apiError = useApiError();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [donePassword, setDonePassword] = useState<string | null>(null);

  if (donePassword) {
    const message = buildInviteMessage({
      displayName: user.displayName,
      username: user.username,
      password: donePassword,
      origin: resolveOrigin(appOrigin),
      locale,
      isPasswordReset: true,
    });
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("invite.resetReadyTitle")}</DialogTitle>
            <DialogDescription>{t("resetDone")}</DialogDescription>
          </DialogHeader>
          <InviteCard message={message} copyLabel={t("invite.copyButton")} copiedLabel={t("invite.copiedButton")} />
          <DialogFooter>
            <Button type="button" onClick={onClose}>
              {t("done")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("resetTitle", { name: user.displayName })}</DialogTitle>
        </DialogHeader>
        <form
          id="reset-form"
          className="grid gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (password.length < 6) return;
            setPending(true);
            try {
              await api(`/users/${user.id}/reset-password`, { body: { password } });
              toast.success(t("resetDone"));
              setDonePassword(password);
            } catch (err) {
              apiError.show(err);
            } finally {
              setPending(false);
            }
          }}
        >
          <Label htmlFor="rp-password">{t("newPassword")}</Label>
          <PasswordInputWithGenerator id="rp-password" autoFocus value={password} onChange={setPassword} />
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="reset-form" disabled={pending || password.length < 6}>
            {pending && <Loader2 className="animate-spin" />}
            {t("resetPassword")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InviteUserDialog({ user, appOrigin, onClose }: { user: UserDTO; appOrigin: string; onClose: () => void }) {
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const apiError = useApiError();
  const [pending, setPending] = useState(false);
  const [tempPassword, setTempPassword] = useState<string | null>(null);

  const origin = resolveOrigin(appOrigin);
  const message = buildInviteMessage({
    displayName: user.displayName,
    username: user.username,
    password: tempPassword,
    origin,
    locale,
    isPasswordReset: tempPassword !== null,
  });

  async function resetAndCopy() {
    setPending(true);
    const nextPassword = generateTemporaryPassword(12);
    try {
      await api(`/users/${user.id}/reset-password`, { body: { password: nextPassword } });
      setTempPassword(nextPassword);
      const fullMessage = buildInviteMessage({
        displayName: user.displayName,
        username: user.username,
        password: nextPassword,
        origin,
        locale,
        isPasswordReset: true,
      });
      const copied = await copyText(fullMessage);
      toast.success(copied ? t("invite.resetAndCopiedToast") : t("resetDone"));
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("invite.dialogTitle", { name: user.displayName })}</DialogTitle>
          <DialogDescription>@{user.username}</DialogDescription>
        </DialogHeader>

        {!tempPassword && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">{t("invite.noPlaintextHint")}</p>
            {user.lastLoginAt && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{t("invite.activeSessionWarning")}</span>
              </div>
            )}
          </div>
        )}

        <InviteCard
          message={message}
          copyLabel={tempPassword ? t("invite.copyButton") : t("invite.copyLinkOnly")}
          copiedLabel={t("invite.copiedButton")}
          variant={tempPassword ? "default" : "outline"}
        />

        <DialogFooter>
          {tempPassword ? (
            <Button type="button" onClick={onClose}>
              {t("done")}
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
                {tc("close")}
              </Button>
              <Button type="button" onClick={() => void resetAndCopy()} disabled={pending}>
                {pending ? <Loader2 className="animate-spin" /> : <KeyRound />}
                {t("invite.resetAndCopy")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteUserDialog({ user, onClose }: { user: UserDTO; onClose: () => void }) {
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const formatApiError = apiError.message;
  const [impact, setImpact] = useState<UserDeleteImpact | null>(null);
  const [loadingImpact, setLoadingImpact] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<UserDeleteImpact>(`/users/${user.id}/delete-impact`)
      .then((data) => {
        if (!cancelled) {
          setImpact(data);
          setLoadingImpact(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(formatApiError(err));
          setLoadingImpact(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user.id, formatApiError]);

  const needsConfirmInput = impact ? hasUserDeleteImpact(impact) : false;
  const canConfirm =
    !loadingImpact &&
    !loadError &&
    impact !== null &&
    !submitting &&
    (!needsConfirmInput || matchesDeleteConfirmation(confirmText, user.username));

  async function handleDelete() {
    if (!canConfirm) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await api(`/users/${user.id}`, { method: "DELETE" });
      toast.success(t("delete.done", { name: user.displayName }));
      onClose();
      router.refresh();
    } catch (err) {
      const msg = apiError.message(err);
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AlertDialog open onOpenChange={(o) => !o && !submitting && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("delete.dialogTitle", { name: user.displayName })}</AlertDialogTitle>
          <AlertDialogDescription>{t("delete.warning", { username: user.username })}</AlertDialogDescription>
        </AlertDialogHeader>

        {loadingImpact && (
          <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin shrink-0" />
            <span>{t("delete.loadingImpact")}</span>
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-xs text-red-700 dark:text-red-300"
          >
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>{t("delete.impactLoadError")}</span>
          </div>
        )}

        {impact && !needsConfirmInput && (
          <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
            {t("delete.cleanAccount")}
          </div>
        )}

        {impact && needsConfirmInput && (
          <div className="space-y-3">
            {(impact.workLogs > 0 || impact.weeklyReports > 0) && (
              <div className="space-y-1.5 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-xs text-red-700 dark:text-red-300">
                <p className="font-medium">{t("delete.cascadeTitle")}</p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {impact.workLogs > 0 && <li>{t("delete.itemWorkLogs", { count: impact.workLogs })}</li>}
                  {impact.weeklyReports > 0 && <li>{t("delete.itemWeeklyReports", { count: impact.weeklyReports })}</li>}
                </ul>
              </div>
            )}
            {(impact.tasks > 0 || impact.docs > 0 || impact.ledDepartments > 0) && (
              <div className="space-y-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                <p className="font-medium">{t("delete.preserveTitle")}</p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {impact.tasks > 0 && <li>{t("delete.itemTasks", { count: impact.tasks })}</li>}
                  {impact.docs > 0 && <li>{t("delete.itemDocs", { count: impact.docs })}</li>}
                  {impact.ledDepartments > 0 && (
                    <li>{t("delete.itemLedDepartments", { count: impact.ledDepartments })}</li>
                  )}
                </ul>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="delete-user-confirm">{t("delete.confirmLabel", { username: user.username })}</Label>
              <Input
                id="delete-user-confirm"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canConfirm) {
                    e.preventDefault();
                    void handleDelete();
                  }
                }}
                placeholder={t("delete.confirmPlaceholder", { username: user.username })}
                autoComplete="off"
                spellCheck={false}
                className="font-mono text-sm"
              />
            </div>
          </div>
        )}

        {submitError && (
          <p role="alert" className="text-xs text-destructive">
            {submitError}
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>{tc("cancel")}</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={!canConfirm} onClick={() => void handleDelete()}>
            {submitting && <Loader2 className="animate-spin" />}
            {submitting ? t("delete.deleting") : t("delete.confirm")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
