"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { AlertTriangle, Bot, KeyRound, Loader2, Plus, Trash2 } from "lucide-react";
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
import type { ApiKeyDTO } from "@/server/services/api-keys";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { useUrlState } from "../tasks/use-url-state";

type U = { id: number; username: string; displayName: string; avatarColor: string | null };
type Props = { keys: ApiKeyDTO[]; users: U[]; isAdmin: boolean; showAll: boolean; me: U; origin: string };

export function ApiKeysManager({ keys, users, isAdmin, showAll, me, origin }: Props) {
  const t = useTranslations("apiKeys");
  const { update, pending } = useUrlState();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKeyDTO | null>(null);
  const [newSecret, setNewSecret] = useState<string | null>(null);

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
        <div className={cn("overflow-hidden rounded-xl border bg-card transition-opacity", pending && "opacity-60")}>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">{t("columns.name")}</TableHead>
                {showAll && <TableHead className="hidden md:table-cell">{t("columns.owner")}</TableHead>}
                <TableHead className="hidden sm:table-cell">{t("columns.lastUsed")}</TableHead>
                <TableHead className="hidden lg:table-cell">{t("columns.expires")}</TableHead>
                <TableHead>{t("columns.status")}</TableHead>
                <TableHead className="w-12 pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.map((k) => (
                <KeyRow key={k.id} k={k} showOwner={showAll} onRevoke={() => setRevoking(k)} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <McpSetup origin={origin} secret={newSecret} />

      {creating && (
        <CreateKeyDialog
          users={users}
          isAdmin={isAdmin}
          me={me}
          origin={origin}
          onCreated={setNewSecret}
          onClose={() => setCreating(false)}
        />
      )}
      {revoking && <RevokeDialog k={revoking} onClose={() => setRevoking(null)} />}
    </>
  );
}

function KeyRow({ k, showOwner, onRevoke }: { k: ApiKeyDTO; showOwner: boolean; onRevoke: () => void }) {
  const t = useTranslations("apiKeys");
  const format = useFormatter();
  const tone = k.status === "active" ? "bg-success" : k.status === "expired" ? "bg-warning" : "bg-muted-foreground";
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
  onCreated: (secret: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("apiKeys");
  const tm = useTranslations("mcp");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState("never");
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
          ...(userId !== me.id && { userId }),
        },
      });
      setSecret(res.secret);
      onCreated(res.secret);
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
      <DialogContent className="sm:max-w-md">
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

function RevokeDialog({ k, onClose }: { k: ApiKeyDTO; onClose: () => void }) {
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

function McpSetup({ origin, secret }: { origin: string; secret: string | null }) {
  const t = useTranslations("mcp");
  const key = secret ?? t("keyPlaceholder");
  const endpoint = `${origin}/api/mcp`;
  const agentPrompt = t("agentPrompt", { endpoint, key });
  const cursor = JSON.stringify({ mcpServers: { vertex: { url: endpoint, headers: { Authorization: `Bearer ${key}` } } } }, null, 2);
  const claudeCode = `claude mcp add --transport http vertex ${endpoint} \\\n  --header "Authorization: Bearer ${key}"`;
  const desktop = JSON.stringify(
    {
      mcpServers: {
        vertex: {
          command: "node",
          args: ["/path/to/vertex/mcp-bridge/vertex-mcp.mjs"],
          env: { VERTEX_URL: origin, VERTEX_API_KEY: key },
        },
      },
    },
    null,
    2,
  );
  const stdio = `VERTEX_URL=${origin} VERTEX_API_KEY=${key} \\\n  node /path/to/vertex/mcp-bridge/vertex-mcp.mjs`;
  return (
    <section className="space-y-4 rounded-xl border bg-card p-5">
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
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
        <CopyButton value={agentPrompt} label={t("copyAgentPrompt")} variant="outline" />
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
      <p className="text-xs text-muted-foreground">{t("tools")}</p>
    </section>
  );
}
