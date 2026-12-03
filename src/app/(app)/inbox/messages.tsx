"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, Loader2, MessageSquare, Search, Send, Smile, SquarePen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAppData } from "@/components/app-data";
import { RelativeTime } from "@/components/date-label";
import { EmojiPickerPopover } from "@/components/emoji-picker-popover";
import { CountBadge, useUnread } from "@/components/inbox/unread-provider";
import { EmptyState } from "@/components/empty-state";
import { RichCommentBody } from "@/components/rich-comment-body";
import { UserAvatar } from "@/components/user-avatar";
import { UserPicker } from "@/components/user-picker";
import type { ConversationDTO, ThreadDTO } from "@/server/services/messages";
import { insertTextAtRange } from "@/lib/comment-tokens";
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
  const [filter, setFilter] = useState("");
  const people = useMemo(() => users.filter((u) => u.id !== me.id), [users, me.id]);
  const activePerson: Person | undefined = active ? (list.find((c) => c.user.id === active)?.user ?? users.find((u) => u.id === active)) : undefined;

  const q = filter.trim().toLowerCase();
  const filteredConversations = useMemo(
    () => (q ? list.filter((c) => c.user.displayName.toLowerCase().includes(q) || c.user.username.toLowerCase().includes(q) || c.last.body.toLowerCase().includes(q)) : list),
    [list, q],
  );
  const otherPeople = useMemo(() => {
    if (!q) return [];
    const existingIds = new Set(list.map((c) => c.user.id));
    return people.filter(
      (p) => !existingIds.has(p.id) && (p.displayName.toLowerCase().includes(q) || p.username.toLowerCase().includes(q)),
    );
  }, [people, list, q]);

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
    <div className="grid h-[min(42rem,calc(100dvh-13rem))] min-h-[28rem] overflow-hidden rounded-xl border bg-card md:grid-cols-[17.5rem_minmax(0,1fr)]">
      <div className={cn("flex min-h-0 flex-col overflow-hidden border-r", (active || composing) && "hidden md:flex")}>
        <div className="space-y-2 border-b p-2">
          <Button variant="outline" size="sm" className="w-full" onClick={() => (setComposing(true), setActive(null))}>
            <SquarePen />
            {t("newMessage")}
          </Button>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("searchPlaceholder")}
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
        <div className="vx-stagger min-h-0 flex-1 overflow-y-auto p-1">
          {filteredConversations.length === 0 && otherPeople.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t("empty")}</p>
          ) : (
            <>
              {filteredConversations.map((c) => (
                <button
                  key={c.user.id}
                  type="button"
                  onClick={() => open(c.user.id)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted/70",
                    active === c.user.id && "bg-accent/60",
                  )}
                >
                  <UserAvatar user={c.user} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{c.user.displayName}</span>
                      <RelativeTime date={c.last.createdAt} className="ml-auto shrink-0 text-[11px] text-muted-foreground" />
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="truncate text-xs text-muted-foreground">
                        {c.last.fromMe && t("you")}
                        {c.last.body}
                      </span>
                      <CountBadge count={c.unread} className="ml-auto shrink-0" />
                    </span>
                  </span>
                </button>
              ))}
              {otherPeople.length > 0 && (
                <div className="mt-1 border-t pt-1">
                  {otherPeople.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setFilter("");
                        open(p.id);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted/70"
                    >
                      <UserAvatar user={p} size="md" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{p.displayName}</span>
                        <span className="block truncate text-xs text-muted-foreground">@{p.username}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <div className={cn("min-h-0 min-w-0 overflow-hidden", !active && !composing && "hidden md:block")}>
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
  const { me, users } = useAppData();
  const apiError = useApiError();
  const [data, setData] = useState<ThreadDTO | null>(null);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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

  function insertEmoji(emoji: string) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const { next, cursor } = insertTextAtRange(body, start, end, emoji);
    setBody(next);
    window.requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(cursor, cursor);
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2.5 border-b px-3 py-2">
        <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={onBack} aria-label={t("back")}>
          <ArrowLeft />
        </Button>
        <UserAvatar user={person} size="md" />
        <div className="min-w-0">
          <span className="block truncate text-sm font-medium">{person.displayName}</span>
          <span className="block truncate text-[11px] text-muted-foreground">@{person.username}</span>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 py-3">
        {!data ? (
          <div className="flex justify-center py-10">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </div>
        ) : data.messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{t("noMessages")}</p>
        ) : (
          data.messages.map((m) => (
            <div key={m.id} className={cn("flex", m.fromMe && "justify-end")}>
              <div
                className={cn(
                  "max-w-[80%] rounded-2xl px-3 py-1.5 text-sm leading-relaxed break-words",
                  m.fromMe ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted",
                )}
              >
                <RichCommentBody body={m.body} users={users} currentUsername={me.username} inverted={m.fromMe} />
                <span
                  className={cn(
                    "mt-0.5 flex items-center gap-1.5 text-[10px]",
                    m.fromMe ? "justify-end text-primary-foreground/75" : "text-muted-foreground",
                  )}
                >
                  <RelativeTime date={m.createdAt} />
                  {m.fromMe && <span>· {m.readAt ? t("read") : t("unread")}</span>}
                </span>
              </div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>
      <div className="shrink-0 space-y-1.5 border-t p-2">
        <div className="flex items-end gap-1.5">
          <EmojiPickerPopover onSelect={insertEmoji} align="start" side="top">
            <Button type="button" variant="ghost" size="icon-sm" className="shrink-0" aria-label={t("emoji")}>
              <Smile className="size-4" />
            </Button>
          </EmojiPickerPopover>
          <Textarea
            ref={textareaRef}
            value={body}
            rows={2}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t("placeholder")}
            className="min-h-0 resize-none"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <Button size="icon" onClick={send} disabled={!body.trim() || sending} aria-label={t("send")} className="shrink-0">
            {sending ? <Loader2 className="animate-spin" /> : <Send />}
          </Button>
        </div>
        <p className="px-1 text-[11px] text-muted-foreground">{t("shortcut")}</p>
      </div>
    </div>
  );
}
