"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Send,
  ShieldCheck,
  Trash2,
  Webhook,
  XCircle,
} from "lucide-react";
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
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { CodeBlock, CopyButton } from "@/components/code-block";
import { RelativeTime } from "@/components/date-label";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import type { WebhookFormat } from "@/db/schema";
import type { DeliveryDTO, WebhookDTO } from "@/server/services/webhooks";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { ALL_EVENTS, WEBHOOK_EVENT_GROUPS } from "@/lib/webhook-events";

const WEBHOOK_FORMATS: readonly WebhookFormat[] = ["generic_json", "wecom_markdown", "feishu_card"] as const;

type ProjectOption = { id: number; key: string; name: string; color: string | null };

const MAX_ATTEMPTS = 6;
const ALL = "__all__";

const VERIFY_SNIPPET = `import crypto from "node:crypto";

function verify(req, rawBody, secret) {
  const ts = req.headers["x-engdeck-timestamp"];
  const expected = "sha256=" + crypto
    .createHmac("sha256", secret)
    .update(\`\${ts}.\${rawBody}\`)
    .digest("hex");
  const given = req.headers["x-engdeck-signature"] ?? "";
  const fresh = Math.abs(Date.now() / 1000 - Number(ts)) < 300;
  return fresh && given.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}`;

function useEventLabel() {
  const t = useTranslations("webhooks");
  return (event: string) => (event === ALL_EVENTS ? t("allEvents") : t.has(`events.${event}` as never) ? t(`events.${event}` as never) : event);
}

export function WebhooksManager({ hooks, projects }: { hooks: WebhookDTO[]; projects: ProjectOption[] }) {
  const t = useTranslations("webhooks");
  const [editing, setEditing] = useState<WebhookDTO | "new" | null>(null);
  const [deleting, setDeleting] = useState<WebhookDTO | null>(null);
  const [logFor, setLogFor] = useState<WebhookDTO | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus />
            {t("new")}
          </Button>
        }
      />
      {hooks.length === 0 ? (
        <EmptyState
          icon={Webhook}
          description={t("empty")}
          action={
            <Button variant="outline" onClick={() => setEditing("new")}>
              <Plus />
              {t("new")}
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {hooks.map((h) => (
            <WebhookCard
              key={h.id}
              hook={h}
              onEdit={() => setEditing(h)}
              onDelete={() => setDeleting(h)}
              onLog={() => setLogFor(h)}
              onSecret={setRevealedSecret}
            />
          ))}
        </div>
      )}

      <details className="vx-details group rounded-xl border bg-card p-5">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-medium">
          <ShieldCheck className="size-4 text-primary" />
          {t("verify.title")}
          <ChevronRight className="ml-auto size-4 text-muted-foreground transition-transform duration-[var(--vx-duration-feedback)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none group-open:rotate-90" />
        </summary>
        <div className="mt-3 space-y-3">
          <p className="text-sm text-muted-foreground">{t("verify.body")}</p>
          <CodeBlock code={VERIFY_SNIPPET} />
        </div>
      </details>

      <WebhookDialog
        open={editing !== null}
        hook={editing === "new" ? null : editing}
        projects={projects}
        onClose={() => setEditing(null)}
        onSecret={setRevealedSecret}
      />
      <SecretRevealDialog key={revealedSecret ?? "none"} secret={revealedSecret} onClose={() => setRevealedSecret(null)} />
      <DeleteDialog open={deleting !== null} hook={deleting} onClose={() => setDeleting(null)} />
      <DeliveriesSheet hook={logFor} onClose={() => setLogFor(null)} />
    </>
  );
}

function WebhookCard({
  hook,
  onEdit,
  onDelete,
  onLog,
  onSecret,
}: {
  hook: WebhookDTO;
  onEdit: () => void;
  onDelete: () => void;
  onLog: () => void;
  onSecret: (secret: string) => void;
}) {
  const t = useTranslations("webhooks");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const eventLabel = useEventLabel();
  const [busy, setBusy] = useState<string | null>(null);
  const allEvents = hook.events.includes(ALL_EVENTS);

  async function run(kind: string, fn: () => Promise<void>) {
    setBusy(kind);
    try {
      await fn();
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setBusy(null);
    }
  }

  const toggle = (isActive: boolean) =>
    run("toggle", async () => {
      await api(`/webhooks/${hook.id}`, { method: "PATCH", body: { isActive } });
      toast.success(isActive ? t("activated") : t("deactivated"));
    });
  const test = () =>
    run("test", async () => {
      const d = await api<DeliveryDTO>(`/webhooks/${hook.id}/test`, { method: "POST" });
      if (d.status === "delivered") toast.success(t("testOk", { status: d.responseStatus ?? 200 }));
      else toast.error(t("testFailed", { reason: d.responseStatus ? `HTTP ${d.responseStatus}` : (d.responseBody ?? "—") }));
    });
  const rotate = () => {
    if (!window.confirm(t("rotateConfirm"))) return;
    run("rotate", async () => {
      const updated = await api<WebhookDTO & { secret?: string }>(`/webhooks/${hook.id}`, {
        method: "PATCH",
        body: { rotateSecret: true },
      });
      toast.success(t("rotated"));
      if (updated?.secret) onSecret(updated.secret);
    });
  };

  return (
    <article className={cn("rounded-xl border bg-card p-4 transition-opacity sm:p-5", !hook.isActive && "opacity-70")}>
      <div className="flex items-start gap-3">
        <div className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg", hook.isActive ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
          <Webhook className="size-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="font-medium">{hook.name}</h3>
            <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
              {hook.project ? `${hook.project.key} · ${hook.project.name}` : t("allProjects")}
            </span>
            <span className="rounded-md border border-primary/25 bg-primary/5 px-1.5 py-0.5 text-xs font-medium text-primary">
              {t(`formats.${hook.format ?? "generic_json"}` as never)}
            </span>
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground">{hook.url}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Switch checked={hook.isActive} disabled={busy === "toggle"} onCheckedChange={toggle} aria-label={hook.isActive ? t("active") : t("paused")} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={tc("actions")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil />
                {tc("edit")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={rotate}>
                <RotateCcw />
                {t("rotate")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                <Trash2 />
                {tc("delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5 sm:pl-12">
        {(allEvents ? [ALL_EVENTS] : hook.events.slice(0, 6)).map((e) => (
          <span key={e} className="rounded-md border px-1.5 py-0.5 text-xs">
            {eventLabel(e)}
          </span>
        ))}
        {!allEvents && hook.events.length > 6 && <span className="px-1 py-0.5 text-xs text-muted-foreground">+{hook.events.length - 6}</span>}
      </div>

      <div className="mt-3 flex items-center gap-2 sm:pl-12">
        <span className="shrink-0 text-xs text-muted-foreground">{t("secret")}</span>
        <code className="min-w-0 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{hook.secretMasked}</code>
      </div>

      <div className="mt-3 flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:pl-12">
        <p className="flex-1 text-xs text-muted-foreground">
          {hook.stats.total ? (
            <>
              {t("stats", { total: hook.stats.total })}
              {hook.stats.failed > 0 && <span className="text-destructive"> · {t("statsFailed", { failed: hook.stats.failed })}</span>}
              {hook.stats.lastAt && (
                <>
                  {" · "}
                  {t("lastDelivery")} <RelativeTime date={hook.stats.lastAt} />
                </>
              )}
            </>
          ) : (
            t("noDeliveries")
          )}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={test} disabled={busy === "test"}>
            {busy === "test" ? <Loader2 className="animate-spin" /> : <Send />}
            {t("test")}
          </Button>
          <Button variant="outline" size="sm" onClick={onLog}>
            <ScrollText />
            {t("deliveries")}
          </Button>
        </div>
      </div>
    </article>
  );
}

function SecretRevealDialog({ secret, onClose }: { secret: string | null; onClose: () => void }) {
  const t = useTranslations("webhooks");
  const tc = useTranslations("common");
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed" | null>(null);

  if (!secret) return null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t("secretCreated.title")}</DialogTitle>
        </DialogHeader>
        <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          <p>{t("secretCreated.warning")}</p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border bg-muted/50 p-2 pl-3">
          <code className="min-w-0 flex-1 font-mono text-sm break-all select-all">{secret}</code>
          <CopyButton
            value={secret}
            label={tc("copy")}
            showToast={false}
            onCopy={(ok) => setCopyStatus(ok ? "copied" : "failed")}
            variant="outline"
          />
        </div>
        <div className="flex justify-end">
          <span
            role="status"
            className={cn("text-xs font-medium", copyStatus === "failed" ? "text-destructive" : "text-success")}
          >
            {copyStatus === "copied" ? tc("copied") : copyStatus === "failed" ? tc("copyFailed") : ""}
          </span>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>{t("secretCreated.done")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WebhookDialog({
  open,
  hook,
  projects,
  onClose,
  onSecret,
}: {
  open: boolean;
  hook: WebhookDTO | null;
  projects: ProjectOption[];
  onClose: () => void;
  onSecret: (secret: string) => void;
}) {
  const t = useTranslations("webhooks");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const eventLabel = useEventLabel();
  const [displayedHook, setDisplayedHook] = useState<WebhookDTO | null>(hook);
  const [wasOpen, setWasOpen] = useState(open);
  const [name, setName] = useState(hook?.name ?? "");
  const [url, setUrl] = useState(hook?.url ?? "");
  const [projectId, setProjectId] = useState<number | null>(hook?.project?.id ?? null);
  const [format, setFormat] = useState<WebhookFormat>(hook?.format ?? "generic_json");
  const [events, setEvents] = useState<Set<string>>(() => new Set(hook?.events ?? [ALL_EVENTS]));
  const [isActive, setIsActive] = useState(hook?.isActive ?? true);
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [pending, setPending] = useState(false);

  if (open && (!wasOpen || hook !== displayedHook)) {
    setDisplayedHook(hook);
    setName(hook?.name ?? "");
    setUrl(hook?.url ?? "");
    setProjectId(hook?.project?.id ?? null);
    setFormat(hook?.format ?? "generic_json");
    setEvents(new Set(hook?.events ?? [ALL_EVENTS]));
    setIsActive(hook?.isActive ?? true);
    setErrors({});
    setPending(false);
  }
  if (wasOpen !== open) {
    setWasOpen(open);
  }

  const all = events.has(ALL_EVENTS);

  function toggleEvent(e: string, on: boolean) {
    setEvents((prev) => {
      const next = new Set(prev);
      next.delete(ALL_EVENTS);
      if (on) next.add(e);
      else next.delete(e);
      return next;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs = {
      name: name.trim() ? null : "",
      url: /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(url.trim()) ? null : t("form.urlInvalid"),
      events: events.size ? null : t("form.eventsRequired"),
    };
    setErrors(errs);
    if (Object.values(errs).some((v) => v !== null)) return;
    setPending(true);
    const body = { name: name.trim(), url: url.trim(), projectId, format, events: [...events], isActive };
    try {
      if (displayedHook) {
        await api(`/webhooks/${displayedHook.id}`, { method: "PATCH", body });
        toast.success(t("form.updated"));
        onClose();
      } else {
        const created = await api<WebhookDTO & { secret?: string }>("/webhooks", { body });
        toast.success(t("form.created"));
        onClose();
        if (created?.secret) onSecret(created.secret);
      }
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{displayedHook ? t("form.editTitle") : t("form.createTitle")}</DialogTitle>
        </DialogHeader>
        <form id="webhook-form" onSubmit={submit} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="wh-name">{t("form.name")}</Label>
              <Input id="wh-name" autoFocus value={name} maxLength={120} placeholder={t("form.namePlaceholder")} aria-invalid={errors.name != null} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label>{t("form.project")}</Label>
              <Select value={projectId ? String(projectId) : ALL} onValueChange={(v) => setProjectId(v === ALL ? null : Number(v))}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t("allProjects")}</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      <span className="size-2 rounded-full" style={{ backgroundColor: p.color ?? "#6366f1" }} />
                      {p.key} · {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="wh-url">{t("form.url")}</Label>
            <Input id="wh-url" type="url" inputMode="url" value={url} placeholder="https://example.com/hooks/engdeck" aria-invalid={errors.url != null} onChange={(e) => setUrl(e.target.value)} className="font-mono text-sm" />
            {errors.url && <p className="text-xs text-destructive">{errors.url}</p>}
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">{t("form.projectHint")}</p>
          <div className="grid gap-2">
            <Label>{t("form.format")}</Label>
            <Select value={format} onValueChange={(v) => setFormat(v as WebhookFormat)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WEBHOOK_FORMATS.map((f) => (
                  <SelectItem key={f} value={f}>
                    {t(`formats.${f}` as never)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{t("form.formatHint")}</p>
          </div>
          <fieldset className="grid gap-3">
            <legend className="mb-2 text-sm font-medium">{t("form.events")}</legend>
            <label className="flex items-start gap-2.5 rounded-lg border p-3">
              <Checkbox checked={all} onCheckedChange={(v) => setEvents(new Set(v ? [ALL_EVENTS] : []))} className="mt-0.5" />
              <span>
                <span className="block text-sm font-medium">{t("allEvents")}</span>
                <span className="block text-xs text-muted-foreground">{t("form.allEventsHint")}</span>
              </span>
            </label>
            <div className={cn("grid gap-4 sm:grid-cols-2", all && "pointer-events-none opacity-50")}>
              {WEBHOOK_EVENT_GROUPS.map((g) => (
                <div key={g.group} className="space-y-1.5">
                  <p className="text-xs font-medium text-muted-foreground uppercase">{t(`groups.${g.group}` as never)}</p>
                  {g.events.map((e) => (
                    <label key={e} className="flex items-center gap-2 text-sm">
                      <Checkbox checked={all || events.has(e)} onCheckedChange={(v) => toggleEvent(e, !!v)} disabled={all} />
                      {eventLabel(e)}
                      <code className="ml-auto hidden font-mono text-[10px] text-muted-foreground sm:inline">{e}</code>
                    </label>
                  ))}
                </div>
              ))}
            </div>
            {errors.events && <p className="text-xs text-destructive">{errors.events}</p>}
          </fieldset>
          <label className="flex items-center justify-between rounded-lg border p-3">
            <span className="text-sm font-medium">{t("form.activeLabel")}</span>
            <Switch checked={isActive} onCheckedChange={setIsActive} />
          </label>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="webhook-form" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            {displayedHook ? tc("save") : tc("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ open, hook, onClose }: { open: boolean; hook: WebhookDTO | null; onClose: () => void }) {
  const t = useTranslations("webhooks");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [displayed, setDisplayed] = useState<WebhookDTO | null>(hook);
  if (hook && hook !== displayed) setDisplayed(hook);
  const [pending, setPending] = useState(false);

  async function remove(e: React.MouseEvent) {
    e.preventDefault();
    if (!displayed) return;
    setPending(true);
    try {
      await api(`/webhooks/${displayed.id}`, { method: "DELETE" });
      toast.success(t("deleted"));
      onClose();
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onClose()}>
      {displayed && (
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { name: displayed.name })}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={remove} disabled={pending} className="bg-destructive text-white hover:bg-destructive/90">
              {pending && <Loader2 className="animate-spin" />}
              {tc("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
}

type Filter = "all" | "delivered" | "pending" | "failed";

function DeliveriesSheet({ hook, onClose }: { hook: WebhookDTO | null; onClose: () => void }) {
  const t = useTranslations("webhooks.log");
  const tc = useTranslations("common");
  const [filter, setFilter] = useState<Filter>("all");
  const [items, setItems] = useState<DeliveryDTO[] | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  const [reloadKey, setReloadKey] = useState(0);
  const load = () => {
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  useEffect(() => {
    if (!hook) return;
    const ctrl = new AbortController();
    const fetchNow = () =>
      api<DeliveryDTO[]>(`/webhooks/${hook.id}/deliveries?status=${filter}&limit=100`, { signal: ctrl.signal })
        .then((list) => {
          setItems(list);
          setError(false);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setError(true);
        })
        .finally(() => setLoading(false));
    void fetchNow();
    const id = setInterval(fetchNow, 10_000);
    return () => {
      ctrl.abort();
      clearInterval(id);
    };
  }, [hook, filter, reloadKey]);

  const [displayed, setDisplayed] = useState<WebhookDTO | null>(hook);
  const [wasOpen, setWasOpen] = useState(!!hook);
  if (hook && (!wasOpen || hook !== displayed)) {
    setDisplayed(hook);
    setItems(null);
    setError(false);
    setFilter("all");
  }
  if (wasOpen !== !!hook) {
    setWasOpen(!!hook);
  }

  return (
    <Sheet open={!!hook} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="border-b p-4">
          <SheetTitle>
            {t("title")} · {displayed?.name}
          </SheetTitle>
          <SheetDescription>{t("description", { max: MAX_ATTEMPTS })}</SheetDescription>
          <div className="flex items-center gap-2 pt-2">
            <div className="inline-flex flex-wrap rounded-lg bg-muted p-0.5">
              {(["all", "delivered", "pending", "failed"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs transition-colors",
                    filter === f ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(`filter${f[0].toUpperCase()}${f.slice(1)}` as "filterAll")}
                </button>
              ))}
            </div>
            <Button variant="ghost" size="icon-sm" className="ml-auto" onClick={load} disabled={loading} aria-label={tc("retry")}>
              <RefreshCw className={cn(loading && "animate-spin")} />
            </Button>
          </div>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {error ? (
            <EmptyState
              compact
              description={tc("retry")}
              action={
                <Button variant="outline" size="sm" onClick={load}>
                  {tc("retry")}
                </Button>
              }
            />
          ) : items === null ? (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-14 w-full" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState compact icon={ScrollText} description={t("empty")} />
          ) : (
            <ul className="space-y-2">
              {items.map((d) => (
                <DeliveryItem key={d.id} d={d} onRedelivered={load} />
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DeliveryItem({ d, onRedelivered }: { d: DeliveryDTO; onRedelivered: () => void }) {
  const t = useTranslations("webhooks.log");
  const eventLabel = useEventLabel();
  const apiError = useApiError();
  const [pending, setPending] = useState(false);
  const Icon = d.status === "delivered" ? CheckCircle2 : d.status === "failed" ? XCircle : Clock;
  const tone = d.status === "delivered" ? "text-success" : d.status === "failed" ? "text-destructive" : "text-warning";

  async function redeliver() {
    setPending(true);
    try {
      await api(`/webhook-deliveries/${d.id}/redeliver`, { method: "POST" });
      toast.success(t("redelivered"));
      onRedelivered();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <li className="rounded-lg border">
      <details className="vx-details group">
        <summary className="flex cursor-pointer list-none items-center gap-3 p-3">
          <Icon className={cn("size-4 shrink-0", tone)} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm">
              <span className="font-medium">{d.event === "ping" ? "ping" : eventLabel(d.event)}</span>
              <code className="hidden truncate font-mono text-xs text-muted-foreground sm:inline">{d.event}</code>
            </p>
            <p className="text-xs text-muted-foreground">
              <span className={tone}>{t(`status.${d.status}`)}</span>
              {d.responseStatus != null && <> · HTTP {d.responseStatus}</>}
              {d.attempt > 0 && <> · {t("attempts", { count: d.attempt })}</>}
              {d.status === "pending" && d.nextAttemptAt && (
                <>
                  {" · "}
                  {t("nextAttempt")}{" "}
                  <RelativeTime date={d.nextAttemptAt} />
                </>
              )}
            </p>
          </div>
          <span className="shrink-0 text-xs text-muted-foreground">
            <RelativeTime date={d.createdAt} />
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform duration-[var(--vx-duration-feedback)] ease-[var(--vx-ease-arrive)] motion-reduce:transition-none group-open:rotate-90" />
        </summary>
        <div className="space-y-3 border-t p-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{t("request")}</p>
            <CodeBlock code={JSON.stringify(d.payload, null, 2)} className="max-h-64 overflow-y-auto" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{t("response")}</p>
            <pre className="max-h-40 overflow-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs whitespace-pre-wrap">{d.responseBody || t("noResponse")}</pre>
          </div>
          <Button variant="outline" size="sm" onClick={redeliver} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Send />}
            {t("redeliver")}
          </Button>
        </div>
      </details>
    </li>
  );
}
