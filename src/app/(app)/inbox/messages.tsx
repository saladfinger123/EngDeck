"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, Loader2, MessageSquare, Send, SquarePen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAppData } from "@/components/app-data";
import { RelativeTime } from "@/components/date-label";
import { CountBadge, useUnread } from "@/components/inbox/unread-provider";
import { EmptyState } from "@/components/empty-state";
import { UserAvatar } from "@/components/user-avatar";
import { UserPicker } from "@/components/user-picker";
import type { ConversationDTO, ThreadDTO } from "@/server/services/messages";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

type Person = ConversationDTO["user"];

export function Messages({ conversations, initialUser }: { conversations: ConversationDTO[]; initialUser: number | null }) {
  const t = useTranslations("inbox.messages");
  const { me, users } = useAppData();
  const { refresh } = useUnread();
  const [list, setList] = useState(conversations);
  const [active, setActive] = useState<number | null>(initialUser);
  const [composing, setComposing] = useState(false);
  const people = users.filter((u) => u.id !== me.id);
  const activePerson: Person | undefined = active ? (list.find((c) => c.user.id === active)?.user ?? users.find((u) => u.id === active)) : undefined;

  const open = (id: number) => {
    setActive(id);
    setComposing(false);
    setList((l) => l.map((c) => (c.user.id === id ? { ...c, unread: 0 } : c)));
  };

  const onSent = (person: Person, body: string) =>
    setList((l) => [
      { user: person, unread: 0, last: { id: Date.now(), body, createdAt: new Date(), fromMe: true } },
      ...l.filter((c) => c.user.id !== person.id),
    ]);

  return (
    <div className="grid min-h-[28rem] overflow-hidden rounded-xl border bg-card md:grid-cols-[17rem_minmax(0,1fr)]">
      <div className={cn("flex min-h-0 flex-col border-r", (active || composing) && "hidden md:flex")}>
        <div className="border-b p-2">
          <Button variant="outline" size="sm" className="w-full" onClick={() => (setComposing(true), setActive(null))}>
            <SquarePen />
            {t("newMessage")}
          </Button>
        </div>
        <div className="vx-stagger min-h-0 flex-1 overflow-y-auto p-1">
          {list.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t("empty")}</p>
          ) : (
            list.map((c) => (
              <button
                key={c.user.id}
                type="button"
                onClick={() => open(c.user.id)}
                className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted/70", active === c.user.id && "bg-accent/60")}
              >
                <UserAvatar user={c.user} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">{c.user.displayName}</span>
                    <RelativeTime date={c.last.createdAt} className="ml-auto text-[11px] text-muted-foreground" />
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="truncate text-xs text-muted-foreground">
                      {c.last.fromMe && t("you")}
                      {c.last.body}
                    </span>
                    <CountBadge count={c.unread} className="ml-auto" />
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      </div>
      <div className={cn("min-w-0", !active && !composing && "hidden md:block")}>
        {composing && (
          <div className="flex h-full flex-col">
            <div className="flex items-center gap-2 border-b p-2">
              <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={() => setComposing(false)} aria-label={t("back")}>
                <ArrowLeft />
              </Button>
              <span className="text-sm text-muted-foreground">{t("to")}</span>
              <div className="w-60">
                <UserPicker users={people} value={null} allowNone={false} onChange={(id) => id && open(id)} placeholder={t("to")} />
              </div>
            </div>
            <EmptyState className="flex-1" compact icon={MessageSquare} description={t("selectConversation")} />
          </div>
        )}
        {active && activePerson && (
          <Thread key={active} person={activePerson} onBack={() => setActive(null)} onSent={(b) => onSent(activePerson, b)} onRead={refresh} />
        )}
        {!active && !composing && <EmptyState className="h-full" compact icon={MessageSquare} description={t("selectConversation")} />}
      </div>
    </div>
  );
}

function Thread({ person, onBack, onSent, onRead }: { person: Person; onBack: () => void; onSent: (body: string) => void; onRead: () => void }) {
  const t = useTranslations("inbox.messages");
  const apiError = useApiError();
  const [data, setData] = useState<ThreadDTO | null>(null);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api<ThreadDTO>(`/messages/${person.id}`)
      .then((d) => {
        setData(d);
        onRead();
      })
      .catch(() => undefined);
  }, [person.id, onRead]);

  useEffect(() => {
    load();
    const id = window.setInterval(() => document.visibilityState === "visible" && load(), 15_000);
    return () => window.clearInterval(id);
  }, [load]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [data?.messages.length]);

  async function send() {
    const v = body.trim();
    if (!v || sending) return;
    setSending(true);
    try {
      const msg = await api<ThreadDTO["messages"][number]>("/messages", { body: { toUserId: person.id, body: v } });
      setData((d) => (d ? { ...d, messages: [...d.messages, msg] } : d));
      setBody("");
      onSent(v);
    } catch (err) {
      apiError.show(err);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-[28rem] flex-col md:h-full">
      <div className="flex items-center gap-2.5 border-b px-3 py-2">
        <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={onBack} aria-label={t("back")}>
          <ArrowLeft />
        </Button>
        <UserAvatar user={person} size="md" />
        <span className="text-sm font-medium">{person.displayName}</span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {!data ? (
          <div className="flex justify-center py-10">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </div>
        ) : data.messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{t("noMessages")}</p>
        ) : (
          data.messages.map((m) => (
            <div key={m.id} className={cn("flex", m.fromMe && "justify-end")}>
              <div className={cn("max-w-[80%] rounded-2xl px-3 py-1.5 text-sm leading-relaxed whitespace-pre-wrap break-words", m.fromMe ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted")}>
                {m.body}
                <RelativeTime date={m.createdAt} className={cn("mt-0.5 block text-[10px]", m.fromMe ? "text-primary-foreground/70" : "text-muted-foreground")} />
              </div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>
      <div className="space-y-1.5 border-t p-2">
        <div className="flex items-end gap-2">
          <Textarea
            value={body}
            rows={2}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t("placeholder")}
            className="min-h-0 resize-none"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <Button size="icon" onClick={send} disabled={!body.trim() || sending} aria-label={t("send")}>
            {sending ? <Loader2 className="animate-spin" /> : <Send />}
          </Button>
        </div>
        <p className="px-1 text-[11px] text-muted-foreground">{t("shortcut")}</p>
      </div>
    </div>
  );
}
