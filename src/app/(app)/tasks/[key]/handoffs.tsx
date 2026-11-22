"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { ArrowRight, ArrowRightLeft, Check, Loader2, Plus, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useAppData } from "@/components/app-data";
import { RelativeTime } from "@/components/date-label";
import { EmptyState } from "@/components/empty-state";
import { LazyRichTextEditor } from "@/components/rich-text/lazy-editor";
import { RichTextView, type RichValue } from "@/components/rich-text/viewer";
import { UserAvatar } from "@/components/user-avatar";
import { UserPicker } from "@/components/user-picker";
import type { HandoffDTO } from "@/server/services/handoffs";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

type Member = { id: number; username: string; displayName: string; avatarColor: string | null };

const STATUS_TONE = {
  pending: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  accepted: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  rejected: "bg-muted text-muted-foreground",
} as const;

/** 交接单: each round hands the task to someone with written context; accepting makes them the assignee. */
export function Handoffs({ taskKey, handoffs, members, canCreate }: { taskKey: string; handoffs: HandoffDTO[]; members: Member[]; canCreate: boolean }) {
  const t = useTranslations("handoffs");
  const { me } = useAppData();
  const pending = handoffs.find((h) => h.status === "pending");
  const [composing, setComposing] = useState(false);
  const recipients = members.filter((m) => m.id !== me.id);

  return (
    <div className="space-y-4">
      {pending && !pending.canRespond && (
        <p className="rounded-lg border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {t("pendingExists", { name: pending.to?.displayName ?? "—" })}
        </p>
      )}
      {handoffs.length === 0 && !composing && <EmptyState compact icon={ArrowRightLeft} description={t("empty")} />}
      {handoffs.length > 0 && (
        <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[15px] before:w-px before:bg-border">
          {handoffs.toReversed().map((h) => (
            <HandoffCard key={h.id} handoff={h} />
          ))}
        </ol>
      )}
      {canCreate && !pending && (composing ? (
        <Composer taskKey={taskKey} recipients={recipients} onDone={() => setComposing(false)} />
      ) : (
        <Button variant="outline" size="sm" onClick={() => setComposing(true)} disabled={!recipients.length}>
          <Plus />
          {t("new")}
        </Button>
      ))}
      {canCreate && !pending && !recipients.length && <p className="text-xs text-muted-foreground">{t("noRecipients")}</p>}
    </div>
  );
}

function HandoffCard({ handoff: h }: { handoff: HandoffDTO }) {
  const t = useTranslations("handoffs");
  const format = useFormatter();
  const { me } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const [busy, setBusy] = useState<string | null>(null);

  async function respond(status: "accepted" | "rejected") {
    setBusy(status);
    try {
      await api(`/handoffs/${h.id}`, { method: "PATCH", body: { status } });
      if (status === "accepted") {
        const forOther = h.to && h.to.id !== me.id;
        toast.success(forOther ? t("acceptedForToast", { name: h.to!.displayName }) : t("acceptedToast"));
      } else {
        toast.success(t("rejectedToast"));
      }
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setBusy(null);
    }
  }

  async function withdraw() {
    if (!window.confirm(t("withdrawConfirm"))) return;
    setBusy("withdraw");
    try {
      await api(`/handoffs/${h.id}`, { method: "DELETE" });
      toast.success(t("withdrawn"));
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="relative flex gap-3">
      <span
        className={cn(
          "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border bg-card text-xs font-semibold tabular",
          h.status === "pending" && "border-amber-500/50 text-amber-600 dark:text-amber-400",
          h.status === "accepted" && "border-emerald-500/50 text-emerald-600 dark:text-emerald-400",
        )}
      >
        {h.round}
      </span>
      <div className={cn("min-w-0 flex-1 rounded-xl border bg-card", h.canRespond && "border-primary/40 ring-3 ring-primary/10")}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-2 text-sm">
          <span className="font-medium">{t("round", { round: h.round })}</span>
          <span className="inline-flex items-center gap-1.5">
            <UserAvatar user={h.from} size="xs" />
            {h.from?.displayName ?? "—"}
            <ArrowRight className="size-3.5 text-muted-foreground" />
            <UserAvatar user={h.to} size="xs" />
            {h.to?.displayName ?? "—"}
          </span>
          <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-medium", STATUS_TONE[h.status])}>{t(`status.${h.status}`)}</span>
          <RelativeTime date={h.createdAt} className="ml-auto text-xs text-muted-foreground" />
        </div>
        <div className="px-3 py-2.5">
          <RichTextView content={h.content} />
        </div>
        {(h.canRespond || h.canWithdraw || h.respondedAt) && (
          <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2">
            {h.canRespond && h.to?.id === me.id && <p className="mr-auto text-xs text-muted-foreground">{t("awaitingYou", { name: h.from?.displayName ?? "—" })}</p>}
            {h.respondedAt && (
              <p className="mr-auto text-xs text-muted-foreground tabular">
                {t(`status.${h.status}`)} · {format.dateTime(new Date(h.respondedAt), { dateStyle: "medium", timeStyle: "short" })}
              </p>
            )}
            {h.canWithdraw && (
              <Button variant="ghost" size="sm" onClick={withdraw} disabled={!!busy}>
                {busy === "withdraw" ? <Loader2 className="animate-spin" /> : <Undo2 />}
                {t("withdraw")}
              </Button>
            )}
            {h.canRespond && (
              <>
                <Button variant="outline" size="sm" onClick={() => respond("rejected")} disabled={!!busy}>
                  {busy === "rejected" ? <Loader2 className="animate-spin" /> : <X />}
                  {t("reject")}
                </Button>
                <Button size="sm" onClick={() => respond("accepted")} disabled={!!busy}>
                  {busy === "accepted" ? <Loader2 className="animate-spin" /> : <Check />}
                  {t("accept")}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function Composer({ taskKey, recipients, onDone }: { taskKey: string; recipients: Member[]; onDone: () => void }) {
  const t = useTranslations("handoffs");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [to, setTo] = useState<number | null>(null);
  const [content, setContent] = useState<RichValue | null>(null);
  const [pending, setPending] = useState(false);
  const ready = !!to && !!content && !content.empty;

  async function submit() {
    if (!ready) return;
    setPending(true);
    try {
      await api(`/tasks/${taskKey}/handoffs`, { body: { toUserId: to, content: content!.html } });
      toast.success(t("sent"));
      onDone();
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border bg-card p-3">
      <div className="grid gap-1.5 sm:max-w-xs">
        <Label>{t("to")}</Label>
        <UserPicker users={recipients} value={to} onChange={setTo} allowNone={false} placeholder={tc("selectPlaceholder")} />
      </div>
      <div className="grid gap-1.5">
        <Label>{t("content")}</Label>
        <LazyRichTextEditor content={null} placeholder={t("contentPlaceholder")} onChange={setContent} onSubmit={() => submit()} />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDone}>
          {tc("cancel")}
        </Button>
        <Button size="sm" onClick={submit} disabled={!ready || pending}>
          {pending && <Loader2 className="animate-spin" />}
          {t("submit")}
        </Button>
      </div>
    </div>
  );
}
