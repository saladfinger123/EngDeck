"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { KeyRound, Loader2, MoreHorizontal, Pencil, Search, ShieldCheck, UserCheck, UserPlus, UserX, Users } from "lucide-react";
import { toast } from "sonner";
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
import type { DepartmentDTO } from "@/server/services/departments";
import type { UserDTO } from "@/server/services/users";
import { ApiClientError, api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { useUrlState } from "../../tasks/use-url-state";
import { ImportUsersButton } from "./import-users-dialog";

const NONE = "__none__";

type Props = { users: UserDTO[]; departments: DepartmentDTO[]; meId: number; status: "active" | "inactive" | "all" };

export function UsersManager({ users, departments, meId, status }: Props) {
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const { params, update, pending } = useUrlState();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [editing, setEditing] = useState<UserDTO | "new" | null>(null);
  const [resetting, setResetting] = useState<UserDTO | null>(null);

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
            {departments.map((d) => (
              <SelectItem key={d.id} value={String(d.id)}>
                {d.name}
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
          onClose={() => setEditing(null)}
        />
      )}
      {resetting && <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} />}
    </div>
  );
}

function UserDialog({
  user,
  departments,
  isSelf,
  onClose,
}: {
  user: UserDTO | null;
  departments: DepartmentDTO[];
  isSelf: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  const [form, setForm] = useState({
    displayName: user?.displayName ?? "",
    username: user?.username ?? "",
    password: "",
    email: user?.email ?? "",
    title: user?.title ?? "",
    phone: user?.phone ?? "",
    role: user?.role ?? ("employee" as "employee" | "super_admin"),
    departmentId: user?.departmentId ?? null,
  });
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
      if (user) await api(`/users/${user.id}`, { method: "PATCH", body: common });
      else await api("/users", { body: { ...common, username: form.username.trim(), password: form.password } });
      toast.success(user ? t("form.updated") : t("form.created"));
      onClose();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "conflict") setErrors((x) => ({ ...x, username: true }));
      apiError.show(err);
    } finally {
      setPending(false);
    }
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
              <Input id="uf-password" type="password" autoComplete="new-password" value={form.password} aria-invalid={errors.password} onChange={(e) => set("password", e.target.value)} />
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
                {departments.map((d) => (
                  <SelectItem key={d.id} value={String(d.id)}>
                    {d.name}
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

function ResetPasswordDialog({ user, onClose }: { user: UserDTO; onClose: () => void }) {
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const apiError = useApiError();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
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
              onClose();
            } catch (err) {
              apiError.show(err);
            } finally {
              setPending(false);
            }
          }}
        >
          <Label htmlFor="rp-password">{t("newPassword")}</Label>
          <Input id="rp-password" type="password" autoFocus autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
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
