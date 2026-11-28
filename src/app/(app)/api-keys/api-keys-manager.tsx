"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { AlertTriangle, Bot, Check, Copy, KeyRound, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CodeBlock, CopyButton } from "@/components/code-block";
import { RelativeTime } from "@/components/date-label";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { UserAvatar } from "@/components/user-avatar";
import { UserPicker } from "@/components/user-picker";
import { useAppData, type PickerProject } from "@/components/app-data";
import { API_KEY_ACCESS_MODES, type ApiKeyAccessMode } from "@/server/api-key-scope";
import type { ApiKeyDTO } from "@/server/services/api-keys";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { useUrlState } from "../tasks/use-url-state";

type U = { id: number; username: string; displayName: string; avatarColor: string | null };
type ActiveKey = { id: number; secret: string };
type Props = { keys: ApiKeyDTO[]; users: U[]; isAdmin: boolean; showAll: boolean; me: U; origin: string };

export function ApiKeysManager({ keys, users, isAdmin, showAll, me, origin }: Props) {
  const t = useTranslations("apiKeys");
  const { projects } = useAppData();
  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const { update, pending } = useUrlState();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKeyDTO | null>(null);
  const [activeKey, setActiveKey] = useState<ActiveKey | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const activeKeys = keys.filter((k) => k.status === "active");
  const inactiveKeys = keys.filter((k) => k.status !== "active");
  const visibleKeys = showInactive ? keys : activeKeys;

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />
            {t("new")}
          </Button>
        }
      />
      {isAdmin && (
        <div className="inline-flex rounded-lg bg-muted p-0.5">
          {(["mine", "all"] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={(s === "all") === showAll}
              onClick={() => update({ scope: s === "all" ? "all" : null })}
              className={cn(
                "rounded-md px-3 py-1 text-sm transition-colors",
                (s === "all") === showAll ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {s === "all" ? t("allUsers") : t("mine")}
            </button>
          ))}
        </div>
      )}

      {keys.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          description={t("empty")}
          action={
            <Button variant="outline" onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" />
              {t("new")}
            </Button>
          }
        />
      ) : (
        <div className="space-y-2">
          {visibleKeys.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border bg-card px-4 py-8 text-center">
              <p className="text-sm text-muted-foreground">{t("noActiveKeys")}</p>
            </div>
          ) : (
            <div className={cn("overflow-hidden rounded-xl border bg-card transition-opacity", pending && "opacity-60")}>
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4">{t("columns.name")}</TableHead>
                    {showAll && <TableHead className="hidden md:table-cell">{t("columns.owner")}</TableHead>}
                    <TableHead>{t("columns.scope")}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t("columns.lastUsed")}</TableHead>
                    <TableHead className="hidden lg:table-cell">{t("columns.expires")}</TableHead>
                    <TableHead>{t("columns.status")}</TableHead>
                    <TableHead className="w-12 pr-4" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleKeys.map((k) => (
                    <KeyRow key={k.id} k={k} showOwner={showAll} projectMap={projectMap} onRevoke={() => setRevoking(k)} />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {inactiveKeys.length > 0 && (
            <div className="flex justify-end">
              <Button type="button" variant="ghost" size="sm" className="text-xs text-muted-foreground" onClick={() => setShowInactive((v) => !v)}>
                {showInactive ? t("hideInactive", { count: inactiveKeys.length }) : t("showInactive", { count: inactiveKeys.length })}
              </Button>
            </div>
          )}
        </div>
      )}

      <McpSetup origin={origin} secret={activeKey?.secret ?? null} onKeyCreated={setActiveKey} />

      {creating && (
        <CreateKeyDialog
          users={users}
          isAdmin={isAdmin}
          me={me}
          origin={origin}
          onCreated={setActiveKey}
          onClose={() => setCreating(false)}
        />
      )}
      {revoking && <RevokeDialog k={revoking} onRevoked={() => setActiveKey((cur) => (cur?.id === revoking.id ? null : cur))} onClose={() => setRevoking(null)} />}
    </>
  );
}

function KeyRow({
  k,
  showOwner,
  projectMap,
  onRevoke,
}: {
  k: ApiKeyDTO;
  showOwner: boolean;
  projectMap: Map<number, PickerProject>;
  onRevoke: () => void;
}) {
  const t = useTranslations("apiKeys");
  const format = useFormatter();
  const tone = k.status === "active" ? "bg-success" : k.status === "expired" ? "bg-warning" : "bg-muted-foreground";
  const scopeTone =
    k.accessMode === "full"
      ? "border-destructive/30 bg-destructive/10 text-destructive"
      : k.accessMode === "standard"
        ? "border-primary/30 bg-primary/10 text-primary"
        : "border-border bg-muted text-muted-foreground";
  const projectKeys = k.allowedProjectIds?.map((id) => projectMap.get(id)?.key ?? `#${id}`) ?? [];
  return (
    <TableRow className={cn(k.status !== "active" && "opacity-60")}>
      <TableCell className="pl-4">
        <p className="font-medium">{k.name}</p>
        <p className="font-mono text-xs text-muted-foreground">
          {k.prefix}…
          <span className="ml-2 font-sans">
            {t("columns.created")} <RelativeTime date={k.createdAt} />
          </span>
        </p>
      </TableCell>
      {showOwner && (
        <TableCell className="hidden md:table-cell">
          <span className="flex items-center gap-2">
            <UserAvatar user={k.user} size="sm" />
            <span className="truncate text-sm">{k.user.displayName}</span>
          </span>
        </TableCell>
      )}
      <TableCell>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={cn("inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap", scopeTone)}>
            {t(`scope.${k.accessMode}`)}
          </span>
          {projectKeys.length > 0 ? (
            <span className="font-mono text-xs text-muted-foreground">{projectKeys.join(", ")}</span>
          ) : (
            <span className="text-xs text-muted-foreground">{t("scope.allProjects")}</span>
          )}
        </div>
      </TableCell>
      <TableCell className="hidden text-sm text-muted-foreground sm:table-cell">
        {k.lastUsedAt ? <RelativeTime date={k.lastUsedAt} /> : t("never")}
      </TableCell>
      <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
        {k.expiresAt ? format.dateTime(new Date(k.expiresAt), { dateStyle: "medium" }) : t("noExpiry")}
      </TableCell>
      <TableCell>
        <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
          <span className={cn("size-1.5 rounded-full", tone)} />
          {t(`status.${k.status}`)}
        </span>
      </TableCell>
      <TableCell className="pr-4 text-right">
        {k.status !== "revoked" && (
          <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={onRevoke}>
            <Trash2 aria-hidden="true" />
            <span className="hidden sm:inline">{t("revoke")}</span>
          </Button>
        )}
      </TableCell>
    </TableRow>
  );
}

function CreateKeyDialog({
  users,
  isAdmin,
  me,
  origin,
  onCreated,
  onClose,
}: {
  users: U[];
  isAdmin: boolean;
  me: U;
  origin: string;
  onCreated: (key: ActiveKey) => void;
  onClose: () => void;
}) {
  const t = useTranslations("apiKeys");
  const tm = useTranslations("mcp");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const { projects } = useAppData();
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState("never");
  const [accessMode, setAccessMode] = useState<ApiKeyAccessMode>("standard");
  const [allowedProjectIds, setAllowedProjectIds] = useState<number[]>([]);
  const [userId, setUserId] = useState<number>(me.id);
  const [pending, setPending] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed" | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  function handleCopyResult(ok: boolean) {
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    setCopyStatus(ok ? "copied" : "failed");
    statusTimerRef.current = setTimeout(() => {
      setCopyStatus(null);
      statusTimerRef.current = null;
    }, 2000);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setInvalid(true);
    setPending(true);
    try {
      const res = await api<ApiKeyDTO & { secret: string }>("/api-keys", {
        body: {
          name: name.trim(),
          expiresInDays: expiry === "never" ? null : Number(expiry),
          accessMode,
          allowedProjectIds: allowedProjectIds.length > 0 ? allowedProjectIds : null,
          ...(userId !== me.id && { userId }),
        },
      });
      setSecret(res.secret);
      onCreated({ id: res.id, secret: res.secret });
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  if (secret) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{t("created.title")}</DialogTitle>
          </DialogHeader>
          <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <p>{t("created.warning")}</p>
          </div>
          <div className="flex items-center gap-2 rounded-lg border bg-muted/50 p-2 pl-3">
            <code className="min-w-0 flex-1 font-mono text-sm break-all select-all">{secret}</code>
            <CopyButton value={secret} label={tc("copy")} showToast={false} onCopy={handleCopyResult} variant="outline" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{tm("agentPromptWithKey")}</p>
            <span
              role="status"
              className={cn("shrink-0 text-xs font-medium", copyStatus === "failed" ? "text-destructive" : "text-success")}
            >
              {copyStatus === "copied" ? tc("copied") : copyStatus === "failed" ? tc("copyFailed") : ""}
            </span>
          </div>
          <DialogFooter>
            <CopyButton
              value={tm("agentPrompt", { endpoint: `${origin}/api/mcp`, key: secret })}
              label={tm("copyAgentPrompt")}
              showToast={false}
              onCopy={handleCopyResult}
              variant="outline"
            />
            <Button onClick={onClose}>{t("created.done")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("form.title")}</DialogTitle>
          <DialogDescription>{t("form.description")}</DialogDescription>
        </DialogHeader>
        <form id="key-form" onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="key-name">{t("form.name")}</Label>
            <Input
              id="key-name"
              autoFocus
              value={name}
              maxLength={120}
              aria-invalid={invalid}
              placeholder={t("form.namePlaceholder")}
              onChange={(e) => {
                setName(e.target.value);
                setInvalid(false);
              }}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="key-expiry">{t("form.expiry")}</Label>
            <Select value={expiry} onValueChange={setExpiry}>
              <SelectTrigger id="key-expiry" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="30">{t("form.expiry30")}</SelectItem>
                <SelectItem value="90">{t("form.expiry90")}</SelectItem>
                <SelectItem value="365">{t("form.expiry365")}</SelectItem>
                <SelectItem value="never">{t("form.expiryNever")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label>{t("form.accessMode")}</Label>
            <div className="grid gap-2" role="radiogroup" aria-label={t("form.accessMode")}>
              {API_KEY_ACCESS_MODES.map((m) => {
                const selected = accessMode === m;
                return (
                  <label
                    key={m}
                    className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-sm transition-colors",
                      selected ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
                    )}
                  >
                    <input
                      type="radio"
                      name="accessMode"
                      value={m}
                      checked={selected}
                      onChange={() => setAccessMode(m)}
                      className="mt-0.5 accent-primary"
                    />
                    <span className="grid gap-0.5">
                      <span className="font-medium leading-none">{t(`scope.${m}`)}</span>
                      <span className="text-xs text-muted-foreground">{t(`scope.${m}Desc`)}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
          {projects.length > 0 && (
            <div className="grid gap-2">
              <Label>{t("form.allowedProjects")}</Label>
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border p-2.5">
                {projects.map((p) => {
                  const checked = allowedProjectIds.includes(p.id);
                  return (
                    <label key={p.id} className="flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(v) =>
                          setAllowedProjectIds((prev) =>
                            v === true ? (prev.includes(p.id) ? prev : [...prev, p.id]) : prev.filter((id) => id !== p.id),
                          )
                        }
                      />
                      <span className="font-mono text-xs text-muted-foreground">{p.key}</span>
                      <span className="truncate">{p.name}</span>
                    </label>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">{t("form.allowedProjectsHint")}</p>
            </div>
          )}
          {isAdmin && (
            <div className="grid gap-2">
              <Label htmlFor="key-owner">{t("form.owner")}</Label>
              <UserPicker id="key-owner" users={users} value={userId} allowNone={false} onChange={(v) => v && setUserId(v)} className="w-full justify-between" />
              <p className="text-xs text-muted-foreground">{t("form.ownerHint")}</p>
            </div>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="key-form" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
            {t("form.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RevokeDialog({ k, onRevoked, onClose }: { k: ApiKeyDTO; onRevoked: () => void; onClose: () => void }) {
  const t = useTranslations("apiKeys");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [pending, setPending] = useState(false);
  async function revoke(e: React.MouseEvent) {
    e.preventDefault();
    setPending(true);
    try {
      await api(`/api-keys/${k.id}`, { method: "DELETE" });
      toast.success(t("revoked"));
      onRevoked();
      onClose();
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("revokeTitle", { name: k.name })}</AlertDialogTitle>
          <AlertDialogDescription>{t("revokeBody")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={revoke} disabled={pending} className="bg-destructive text-white hover:bg-destructive/90">
            {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
            {t("revoke")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function fallbackCopy(value: string) {
  const el = document.createElement("textarea");
  el.value = value;
  el.readOnly = true;
  el.style.position = "fixed";
  el.style.insetBlockStart = "0";
  el.style.opacity = "0";
  document.body.appendChild(el);
  el.select();
  try {
    if (!document.execCommand("copy")) throw new Error("Copy failed");
  } finally {
    el.remove();
  }
}

async function copyPlainText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    fallbackCopy(value);
  }
}

function autoAgentKeyName() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `MCP Agent (${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())})`;
}

function McpSetup({ origin, secret, onKeyCreated }: { origin: string; secret: string | null; onKeyCreated: (key: ActiveKey) => void }) {
  const t = useTranslations("mcp");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const key = secret ?? t("keyPlaceholder");
  const endpoint = `${origin}/api/mcp`;
  const skillInstallCmd = "npx -y skills add https://github.com/saladfinger123/EngDeck --skill engdeck";
  const agentPrompt = t("agentPrompt", { endpoint, key });
  const cursor = JSON.stringify({ mcpServers: { engdeck: { url: endpoint, headers: { Authorization: `Bearer ${key}` } } } }, null, 2);
  const claudeCode = `claude mcp add --transport http engdeck ${endpoint} \\\n  --header "Authorization: Bearer ${key}"`;
  const desktop = JSON.stringify(
    {
      mcpServers: {
        engdeck: {
          command: "node",
          args: ["/path/to/engdeck/mcp-bridge/engdeck-mcp.mjs"],
          env: { ENGDECK_URL: origin, ENGDECK_API_KEY: key },
        },
      },
    },
    null,
    2,
  );
  const stdio = `ENGDECK_URL=${origin} ENGDECK_API_KEY=${key} \\\n  node /path/to/engdeck/mcp-bridge/engdeck-mcp.mjs`;

  function markCopied() {
    if (timerRef.current) clearTimeout(timerRef.current);
    setCopied(true);
    timerRef.current = setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, 1500);
  }

  async function copyAgentPrompt() {
    if (pending) return;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (secret) {
      try {
        await copyPlainText(agentPrompt);
        markCopied();
        toast.success(tc("copied"));
      } catch {
        setCopied(false);
        toast.error(tc("copyFailed"));
      }
      return;
    }

    setPending(true);
    try {
      const createPromise = api<ApiKeyDTO & { secret: string }>("/api-keys", {
        body: { name: autoAgentKeyName(), expiresInDays: null, accessMode: "standard" },
      });
      let created: (ApiKeyDTO & { secret: string }) | null = null;
      let createErr: unknown = null;
      let copiedOk = false;

      if (typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function") {
        const promptBlobPromise = createPromise
          .then((res) => {
            created = res;
            return new Blob([t("agentPrompt", { endpoint, key: res.secret })], { type: "text/plain" });
          })
          .catch((err) => {
            createErr = err;
            throw err;
          });
        try {
          await navigator.clipboard.write([new ClipboardItem({ "text/plain": promptBlobPromise })]);
          copiedOk = true;
        } catch {
          // Fallback below handles browsers without async ClipboardItem support.
        }
      }

      if (!created && !createErr) {
        try {
          created = await createPromise;
        } catch (err) {
          createErr = err;
        }
      }
      if (createErr) {
        apiError.show(createErr);
        return;
      }
      if (!created) return;

      onKeyCreated({ id: created.id, secret: created.secret });
      router.refresh();

      if (!copiedOk) {
        try {
          await copyPlainText(t("agentPrompt", { endpoint, key: created.secret }));
          copiedOk = true;
        } catch {
          copiedOk = false;
        }
      }

      if (copiedOk) {
        markCopied();
        toast.success(t("agentPromptCopiedWithNewKey"));
      } else {
        setCopied(false);
        toast.error(t("agentPromptCopyRetry"));
      }
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="space-y-4 rounded-xl border bg-card p-5">
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-agent/25 bg-agent/10 text-agent">
          <Bot className="size-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 space-y-1">
          <h2 className="font-medium">{t("title")}</h2>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label className="text-xs text-muted-foreground">{t("endpoint")}</Label>
        <div className="flex items-center gap-2 rounded-lg border bg-muted/50 py-1 pr-1 pl-3">
          <code className="min-w-0 flex-1 truncate font-mono text-sm">{endpoint}</code>
          <CopyButton value={endpoint} />
        </div>
        <p className="text-xs text-muted-foreground">{t("transport")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={copyAgentPrompt}
          disabled={pending}
          data-copied={copied ? "" : undefined}
          aria-label={t("copyAgentPrompt")}
        >
          {pending ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : copied ? (
            <Check aria-hidden="true" />
          ) : (
            <Copy aria-hidden="true" />
          )}
          {t("copyAgentPrompt")}
        </Button>
        <p className="text-xs text-muted-foreground">{t(secret ? "agentPromptWithKey" : "agentPromptWithoutKey")}</p>
      </div>
      {secret && <p className="text-sm font-medium text-success">{t("usingNewKey")}</p>}
      <Tabs defaultValue="cursor">
        <TabsList className="flex-wrap">
          <TabsTrigger value="cursor">Cursor</TabsTrigger>
          <TabsTrigger value="claude-code">Claude Code</TabsTrigger>
          <TabsTrigger value="claude-desktop">Claude Desktop</TabsTrigger>
          <TabsTrigger value="stdio">{t("stdio")}</TabsTrigger>
        </TabsList>
        <TabsContent value="cursor" className="space-y-2 pt-2">
          <p className="text-sm text-muted-foreground">{t("cursorHint")}</p>
          <CodeBlock code={cursor} />
        </TabsContent>
        <TabsContent value="claude-code" className="space-y-2 pt-2">
          <p className="text-sm text-muted-foreground">{t("claudeCodeHint")}</p>
          <CodeBlock code={claudeCode} />
        </TabsContent>
        <TabsContent value="claude-desktop" className="space-y-2 pt-2">
          <p className="text-sm text-muted-foreground">{t("claudeDesktopHint")}</p>
          <CodeBlock code={desktop} />
        </TabsContent>
        <TabsContent value="stdio" className="space-y-2 pt-2">
          <p className="text-sm text-muted-foreground">{t("stdioHint")}</p>
          <CodeBlock code={stdio} />
        </TabsContent>
      </Tabs>
      <div className="grid gap-1.5">
        <Label className="text-xs text-muted-foreground">{t("skillTitle")}</Label>
        <div className="flex items-center gap-2 rounded-lg border bg-muted/50 py-1 pr-1 pl-3">
          <code className="min-w-0 flex-1 truncate font-mono text-xs sm:text-sm">{skillInstallCmd}</code>
          <CopyButton value={skillInstallCmd} />
        </div>
        <p className="text-xs text-muted-foreground">{t("skillHint")}</p>
      </div>
      <p className="text-xs text-muted-foreground">{t("tools")}</p>
    </section>
  );
}
