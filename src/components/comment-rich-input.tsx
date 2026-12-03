"use client";

import "@/components/rich-text/rich-text.css";
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { EditorContent, Node as TiptapNode, mergeAttributes, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { AtSign, Link2, Loader2, Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmojiPickerPopover } from "@/components/emoji-picker-popover";
import { StatusIcon } from "@/components/task-badges";
import { TaskSearchPicker } from "@/components/task-search-picker";
import { UserAvatar } from "@/components/user-avatar";
import { deserializeCommentDoc, detectTriggerToken, serializeCommentDoc } from "@/lib/comment-tokens";
import type { TaskDTO } from "@/server/services/tasks";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

export type CommentMemberRef = {
  id: number;
  username: string;
  displayName: string;
  avatarColor: string | null;
};

export type CommentRichInputHandle = {
  focus: () => void;
};

type ActiveTrigger = {
  trigger: "@" | "#";
  from: number;
  to: number;
  query: string;
};

const CommentMentionNode = TiptapNode.create({
  name: "commentMention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      username: { default: "" },
      displayName: { default: "" },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-comment-mention]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const label = String(node.attrs.displayName || node.attrs.username || "");
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-comment-mention": String(node.attrs.username || ""),
        class:
          "mx-0.5 inline-flex items-center rounded bg-primary/15 px-1.5 py-px text-[0.92em] font-medium text-primary select-none",
      }),
      `@${label}`,
    ];
  },
});

const CommentTaskLinkNode = TiptapNode.create({
  name: "commentTaskLink",
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      key: { default: "" },
      label: { default: "" },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-comment-task-link]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const label = String(node.attrs.label || node.attrs.key || "");
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-comment-task-link": String(node.attrs.key || ""),
        class:
          "mx-0.5 inline-flex max-w-full items-center rounded border border-primary/30 bg-primary/10 px-1.5 py-px font-mono text-xs font-medium text-primary select-none",
      }),
      label,
    ];
  },
});

function readTriggerFromEditor(editor: Editor): ActiveTrigger | null {
  const { selection } = editor.state;
  if (!selection.empty) return null;
  const { $from } = selection;
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\0", "\0");
  const found = detectTriggerToken(textBefore, textBefore.length);
  if (!found) return null;
  const blockStart = $from.start();
  return {
    trigger: found.trigger,
    from: blockStart + found.start,
    to: $from.pos,
    query: found.query,
  };
}

export function CommentRichInput({
  inputRef,
  value,
  onChange,
  onSubmit,
  projectKey,
  users,
  placeholder,
  autoFocus,
  footerLeft,
  footerRight,
}: {
  inputRef?: React.RefObject<CommentRichInputHandle | null>;
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  projectKey: string;
  users: CommentMemberRef[];
  placeholder: string;
  autoFocus?: boolean;
  footerLeft?: React.ReactNode;
  footerRight: React.ReactNode;
}) {
  const t = useTranslations("comments");
  const containerRef = useRef<HTMLDivElement>(null);
  const [trigger, setTrigger] = useState<ActiveTrigger | null>(null);
  const [dismissedFrom, setDismissedFrom] = useState<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [activePopover, setActivePopover] = useState<null | "task" | "emoji">(null);
  const [taskResults, setTaskResults] = useState<TaskDTO[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);

  const lastEmittedRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const onSubmitRef = useRef(onSubmit);
  const triggerRef = useRef<ActiveTrigger | null>(null);
  const activeIndexRef = useRef(activeIndex);
  const mentionMatchesRef = useRef<CommentMemberRef[]>([]);
  const taskResultsRef = useRef<TaskDTO[]>([]);

  const visibleTrigger = value && trigger && dismissedFrom !== trigger.from ? trigger : null;

  const mentionMatches = useMemo(() => {
    if (!visibleTrigger || visibleTrigger.trigger !== "@") return [];
    const q = visibleTrigger.query.toLowerCase();
    return users
      .filter((u) => !q || u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q))
      .slice(0, 8);
  }, [visibleTrigger, users]);

  useEffect(() => {
    onChangeRef.current = onChange;
    onSubmitRef.current = onSubmit;
    triggerRef.current = visibleTrigger;
    activeIndexRef.current = activeIndex;
    mentionMatchesRef.current = mentionMatches;
    taskResultsRef.current = taskResults;
  });

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        bold: false,
        italic: false,
        strike: false,
        code: false,
        codeBlock: false,
        blockquote: false,
        bulletList: false,
        orderedList: false,
        horizontalRule: false,
        link: false,
      }),
      CommentMentionNode,
      CommentTaskLinkNode,
      Placeholder.configure({ placeholder }),
    ],
    content: value ? deserializeCommentDoc(value, users) : undefined,
    immediatelyRender: false,
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: {
        class: "rich-text min-h-[4.25rem] w-full outline-none",
        "aria-label": placeholder,
      },
      handleKeyDown: (_view, event) => {
        if (event.isComposing || event.keyCode === 229) return false;
        const curTrigger = triggerRef.current;
        const matches = curTrigger?.trigger === "@" ? mentionMatchesRef.current : taskResultsRef.current;
        if (curTrigger && matches.length > 0) {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActiveIndex((i) => (i + 1) % matches.length);
            return true;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIndex((i) => (i <= 0 ? matches.length - 1 : i - 1));
            return true;
          }
          if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault();
            const idx = activeIndexRef.current;
            if (curTrigger.trigger === "@") {
              const picked = mentionMatchesRef.current[idx] ?? mentionMatchesRef.current[0];
              if (picked) insertMentionNode(picked, curTrigger);
            } else {
              const picked = taskResultsRef.current[idx] ?? taskResultsRef.current[0];
              if (picked) insertTaskLinkNode(picked, curTrigger);
            }
            return true;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            setDismissedFrom(curTrigger.from);
            return true;
          }
        } else if (curTrigger && event.key === "Escape") {
          event.preventDefault();
          setDismissedFrom(curTrigger.from);
          return true;
        }
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          onSubmitRef.current();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const next = serializeCommentDoc(ed.getJSON());
      lastEmittedRef.current = next;
      onChangeRef.current(next);
      const nextTrigger = readTriggerFromEditor(ed);
      setTrigger(nextTrigger);
      setDismissedFrom(null);
      setActiveIndex(0);
      if (nextTrigger) setActivePopover(null);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      const nextTrigger = readTriggerFromEditor(ed);
      setTrigger(nextTrigger);
      if (!nextTrigger) setDismissedFrom(null);
    },
  });

  useImperativeHandle(
    inputRef,
    () => ({
      focus: () => {
        editor?.commands.focus("end");
      },
    }),
    [editor],
  );

  useEffect(() => {
    if (!editor || value === lastEmittedRef.current) return;
    lastEmittedRef.current = value;
    if (!value) {
      editor.commands.clearContent(false);
    } else {
      editor.commands.setContent(deserializeCommentDoc(value, users), { emitUpdate: false });
    }
  }, [editor, value, users]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        if (triggerRef.current) setDismissedFrom(triggerRef.current.from);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  useEffect(() => {
    if (!visibleTrigger || visibleTrigger.trigger !== "#") return;
    const ctrl = new AbortController();
    const q = visibleTrigger.query.trim();
    const timer = window.setTimeout(() => {
      setTasksLoading(true);
      const qs = new URLSearchParams({ scope: "all", state: "all", pageSize: "8", sort: "updated" });
      if (q) qs.set("q", q);
      else qs.set("project", projectKey);
      api<{ items: TaskDTO[] } | TaskDTO[]>(`/tasks?${qs}`, { signal: ctrl.signal })
        .then((res) => {
          if (!ctrl.signal.aborted) {
            setTaskResults(Array.isArray(res) ? res : res.items);
            setActiveIndex(0);
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (!ctrl.signal.aborted) setTasksLoading(false);
        });
    }, 150);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [visibleTrigger, projectKey]);

  function insertMentionNode(u: CommentMemberRef, range?: ActiveTrigger | null) {
    if (!editor) return;
    const chain = editor.chain().focus();
    if (range) chain.deleteRange({ from: range.from, to: range.to });
    chain
      .insertContent([
        { type: "commentMention", attrs: { username: u.username, displayName: u.displayName } },
        { type: "text", text: " " },
      ])
      .run();
    setTrigger(null);
    setDismissedFrom(null);
    setActiveIndex(0);
  }

  function insertTaskLinkNode(task: { key: string; title: string }, range?: ActiveTrigger | null) {
    if (!editor) return;
    const chain = editor.chain().focus();
    if (range) chain.deleteRange({ from: range.from, to: range.to });
    chain
      .insertContent([
        { type: "commentTaskLink", attrs: { key: task.key, label: `${task.key} ${task.title}` } },
        { type: "text", text: " " },
      ])
      .run();
    setTrigger(null);
    setDismissedFrom(null);
    setActiveIndex(0);
  }

  function stripEmptyTrigger() {
    if (!editor) return;
    const cur = readTriggerFromEditor(editor);
    if (cur && cur.query === "") {
      editor.chain().deleteRange({ from: cur.from, to: cur.to }).run();
    }
    if (cur) setDismissedFrom(cur.from);
    setTrigger(null);
  }

  function handleMentionButton() {
    if (!editor) return;
    setActivePopover(null);
    const cur = readTriggerFromEditor(editor);
    if (cur && cur.trigger === "@" && cur.query === "" && dismissedFrom !== cur.from) {
      editor.chain().focus().deleteRange({ from: cur.from, to: cur.to }).run();
      setTrigger(null);
      return;
    }
    setDismissedFrom(null);
    editor.chain().focus().insertContent("@").run();
  }

  return (
    <div ref={containerRef} className="relative space-y-2">
      <div
        className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30"
        onClick={() => editor?.commands.focus()}
      >
        <EditorContent editor={editor} />
      </div>

      {visibleTrigger && (
        <div className="absolute right-0 bottom-full left-0 z-30 mb-1 max-h-56 overflow-y-auto overscroll-contain rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
          {visibleTrigger.trigger === "@" ? (
            mentionMatches.length === 0 ? (
              <p className="px-2.5 py-3 text-center text-xs text-muted-foreground">{t("noMembers")}</p>
            ) : (
              mentionMatches.map((u, idx) => (
                <button
                  key={u.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insertMentionNode(u, visibleTrigger);
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
                    idx === activeIndex ? "bg-accent text-accent-foreground" : "hover:bg-accent/70 hover:text-accent-foreground",
                  )}
                >
                  <UserAvatar user={u} size="xs" />
                  <span className="truncate font-medium">{u.displayName}</span>
                  <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">@{u.username}</span>
                </button>
              ))
            )
          ) : tasksLoading && taskResults.length === 0 ? (
            <div className="flex justify-center py-4">
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </div>
          ) : taskResults.length === 0 ? (
            <p className="px-2.5 py-3 text-center text-xs text-muted-foreground">{t("noTasks")}</p>
          ) : (
            taskResults.map((task, idx) => (
              <button
                key={task.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertTaskLinkNode(task, visibleTrigger);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
                  idx === activeIndex ? "bg-accent text-accent-foreground" : "hover:bg-accent/70 hover:text-accent-foreground",
                )}
              >
                <StatusIcon status={task.status} />
                <span className="shrink-0 whitespace-nowrap font-mono text-xs text-muted-foreground">{task.key}</span>
                <span className="min-w-0 flex-1 truncate">{task.title}</span>
              </button>
            ))
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={handleMentionButton}
            title={t("mention")}
          >
            <AtSign className="size-3.5" />
            <span className="hidden sm:inline">{t("mentionShort")}</span>
          </Button>
          <TaskSearchPicker
            project={projectKey}
            open={activePopover === "task"}
            onOpenChange={(o) => {
              if (o) {
                stripEmptyTrigger();
                setActivePopover("task");
              } else {
                setActivePopover((cur) => (cur === "task" ? null : cur));
              }
            }}
            onPick={(task) => insertTaskLinkNode(task)}
          >
            <Button type="button" variant="ghost" size="xs" title={t("insertTask")}>
              <Link2 className="size-3.5" />
              <span className="hidden sm:inline">{t("insertTaskShort")}</span>
            </Button>
          </TaskSearchPicker>
          <EmojiPickerPopover
            open={activePopover === "emoji"}
            onOpenChange={(o) => {
              if (o) {
                stripEmptyTrigger();
                setActivePopover("emoji");
              } else {
                setActivePopover((cur) => (cur === "emoji" ? null : cur));
              }
            }}
            onSelect={(emoji) => editor?.chain().focus().insertContent(emoji).run()}
            align="start"
            side="top"
          >
            <Button type="button" variant="ghost" size="xs" title={t("insertEmoji")}>
              <Smile className="size-3.5" />
              <span className="hidden sm:inline">{t("insertEmojiShort")}</span>
            </Button>
          </EmojiPickerPopover>
          {footerLeft && <span className="ml-2 hidden md:inline">{footerLeft}</span>}
        </div>
        {footerRight}
      </div>
    </div>
  );
}
