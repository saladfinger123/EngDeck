"use client";

import "./rich-text.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  ImageIcon,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Loader2,
  Minus,
  Quote,
  Redo2,
  SquareCode,
  Strikethrough,
  Underline,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type RichContent = string | JSONContent | null | undefined;
export type RichValue = { html: string; json: JSONContent; text: string; empty: boolean };
export type ImageUploader = (file: File) => Promise<{ url: string; alt?: string }>;

const extensions = (placeholder?: string, onReadOnlyChecked?: (node: ProseMirrorNode, checked: boolean) => boolean) => [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true, defaultProtocol: "https", HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" } },
  }),
  Image.configure({ inline: false, allowBase64: false }),
  TaskList,
  TaskItem.configure({ nested: true, onReadOnlyChecked }),
  Placeholder.configure({ placeholder: placeholder ?? "" }),
];

/** Legacy descriptions are plain text; turn them into paragraphs so Tiptap keeps line breaks. */
function normalize(content: RichContent): RichContent {
  if (typeof content !== "string") return content ?? null;
  if (!content.trim() || content.trimStart().startsWith("<")) return content;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return content
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

const valueOf = (editor: Editor): RichValue => ({
  html: editor.getHTML(),
  json: editor.getJSON(),
  text: editor.getText(),
  empty: editor.isEmpty,
});

export function RichTextEditor({
  content,
  onChange,
  onSubmit,
  onUploadImage,
  placeholder,
  autoFocus,
  size = "default",
  className,
  contentClassName,
  bordered = true,
}: {
  content: RichContent;
  onChange?: (value: RichValue) => void;
  /** Ctrl/⌘ + Enter or Ctrl/⌘ + S. */
  onSubmit?: (value: RichValue) => void;
  /** When set, shows an image button that uploads via this callback and inserts the returned URL. */
  onUploadImage?: ImageUploader;
  placeholder?: string;
  autoFocus?: boolean;
  size?: "default" | "lg";
  className?: string;
  contentClassName?: string;
  bordered?: boolean;
}) {
  const handlers = useRef({ onChange, onSubmit, onUploadImage });
  const editorRef = useRef<Editor | null>(null);
  useEffect(() => {
    handlers.current = { onChange, onSubmit, onUploadImage };
  });
  const editor = useEditor({
    extensions: extensions(placeholder),
    content: normalize(content),
    immediatelyRender: false,
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: { class: cn("rich-text min-h-32 px-3 py-2.5", size === "lg" && "rich-text-lg min-h-80", contentClassName) },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && (event.key === "Enter" || event.key.toLowerCase() === "s")) {
          const ed = editorRef.current;
          if (ed && handlers.current.onSubmit) {
            event.preventDefault();
            handlers.current.onSubmit(valueOf(ed));
            return true;
          }
        }
        return false;
      },
      handleDrop: (view, event) => {
        const upload = handlers.current.onUploadImage;
        const files = [...(event.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!upload || !files.length) return false;
        event.preventDefault();
        void (async () => {
          for (const file of files) {
            try {
              const { url, alt } = await upload(file);
              const ed = editorRef.current;
              if (ed) ed.chain().focus().setImage({ src: url, alt: alt ?? file.name }).run();
              else view.dispatch(view.state.tr);
            } catch {
              /* toast handled by caller */
            }
          }
        })();
        return true;
      },
      handlePaste: (_view, event) => {
        const upload = handlers.current.onUploadImage;
        const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!upload || !files.length) return false;
        event.preventDefault();
        void (async () => {
          for (const file of files) {
            try {
              const { url, alt } = await upload(file);
              editorRef.current?.chain().focus().setImage({ src: url, alt: alt ?? file.name }).run();
            } catch {
              /* toast handled by caller */
            }
          }
        })();
        return true;
      },
    },
    onUpdate: ({ editor }) => handlers.current.onChange?.(valueOf(editor)),
  });
  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  return (
    <div className={cn(bordered && "rounded-lg border bg-background focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30 dark:bg-input/30", className)}>
      {editor ? <Toolbar editor={editor} onUploadImage={onUploadImage} /> : <div className="h-10 border-b" />}
      {editor ? <EditorContent editor={editor} /> : <Skeleton className={cn("m-3 h-24", size === "lg" && "h-72")} />}
    </div>
  );
}

function Toolbar({ editor, onUploadImage }: { editor: Editor; onUploadImage?: ImageUploader }) {
  const t = useTranslations("editor");
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      task: e.isActive("taskList"),
      quote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
      link: e.isActive("link"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();
  const items: ({ key: string; icon: typeof Bold; active?: boolean; run: () => void; disabled?: boolean } | "|")[] = [
    { key: "heading1", icon: Heading1, active: state.h1, run: () => chain().toggleHeading({ level: 1 }).run() },
    { key: "heading2", icon: Heading2, active: state.h2, run: () => chain().toggleHeading({ level: 2 }).run() },
    { key: "heading3", icon: Heading3, active: state.h3, run: () => chain().toggleHeading({ level: 3 }).run() },
    "|",
    { key: "bold", icon: Bold, active: state.bold, run: () => chain().toggleBold().run() },
    { key: "italic", icon: Italic, active: state.italic, run: () => chain().toggleItalic().run() },
    { key: "underline", icon: Underline, active: state.underline, run: () => chain().toggleUnderline().run() },
    { key: "strike", icon: Strikethrough, active: state.strike, run: () => chain().toggleStrike().run() },
    { key: "code", icon: Code, active: state.code, run: () => chain().toggleCode().run() },
    "|",
    { key: "bulletList", icon: List, active: state.bullet, run: () => chain().toggleBulletList().run() },
    { key: "orderedList", icon: ListOrdered, active: state.ordered, run: () => chain().toggleOrderedList().run() },
    { key: "taskList", icon: ListChecks, active: state.task, run: () => chain().toggleTaskList().run() },
    { key: "blockquote", icon: Quote, active: state.quote, run: () => chain().toggleBlockquote().run() },
    { key: "codeBlock", icon: SquareCode, active: state.codeBlock, run: () => chain().toggleCodeBlock().run() },
    { key: "divider", icon: Minus, run: () => chain().setHorizontalRule().run() },
  ];
  return (
    <div role="toolbar" aria-label={t("toolbar")} className="flex flex-wrap items-center gap-0.5 border-b px-1.5 py-1">
      {items.map((item, i) =>
        item === "|" ? (
          <span key={`sep-${i}`} className="mx-1 h-4 w-px bg-border" />
        ) : (
          <ToolButton key={item.key} label={t(item.key as never)} active={item.active} onClick={item.run} disabled={item.disabled}>
            <item.icon />
          </ToolButton>
        ),
      )}
      <LinkButton editor={editor} active={state.link} />
      {onUploadImage && <ImageButton editor={editor} upload={onUploadImage} />}
      <span className="ml-auto flex items-center gap-0.5">
        <ToolButton label={t("undo")} onClick={() => chain().undo().run()} disabled={!state.canUndo}>
          <Undo2 />
        </ToolButton>
        <ToolButton label={t("redo")} onClick={() => chain().redo().run()} disabled={!state.canRedo}>
          <Redo2 />
        </ToolButton>
      </span>
    </div>
  );
}

function ImageButton({ editor, upload }: { editor: Editor; upload: ImageUploader }) {
  const t = useTranslations("editor");
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function onPick(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const { url, alt } = await upload(file);
      editor.chain().focus().setImage({ src: url, alt: alt ?? file.name }).run();
    } catch {
      toast.error(t("imageUploadFailed"));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }
  return (
    <>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => void onPick(e.target.files)} />
      <ToolButton label={busy ? t("uploadingImage") : t("image")} disabled={busy} onClick={() => inputRef.current?.click()}>
        {busy ? <Loader2 className="animate-spin" /> : <ImageIcon />}
      </ToolButton>
    </>
  );
}

function ToolButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn("text-muted-foreground", active && "bg-accent text-accent-foreground")}
    >
      {children}
    </Button>
  );
}

function LinkButton({ editor, active }: { editor: Editor; active: boolean }) {
  const t = useTranslations("editor");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [href, setHref] = useState("");
  function apply(e: React.FormEvent) {
    e.preventDefault();
    const v = href.trim();
    const c = editor.chain().focus().extendMarkRange("link");
    if (v) c.setLink({ href: /^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith("/") ? v : `https://${v}` }).run();
    else c.unsetLink().run();
    setOpen(false);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setHref((editor.getAttributes("link").href as string | undefined) ?? "");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title={t("link")}
          aria-label={t("link")}
          aria-pressed={active}
          className={cn("text-muted-foreground", active && "bg-accent text-accent-foreground")}
        >
          <Link2 />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="start">
        <form onSubmit={apply} className="flex gap-2">
          <Input autoFocus value={href} onChange={(e) => setHref(e.target.value)} placeholder="https://" className="h-8" />
          <Button type="submit" size="sm" className="h-8">
            {active && !href.trim() ? t("removeLink") : tc("confirm")}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** Read-only rendering. Content goes through the editor schema, so stored HTML is never injected raw. */
export function RichTextView({ content, className, size = "default", onTaskToggle }: { content: RichContent; className?: string; size?: "default" | "lg"; onTaskToggle?: (content: JSONContent) => Promise<boolean> }) {
  const normalized = normalize(content);
  const editorRef = useRef<Editor | null>(null);
  const toggleRef = useRef(onTaskToggle);
  const pendingRef = useRef(false);
  const taskPositions = useRef(new WeakMap<ProseMirrorNode, number>());
  useEffect(() => { toggleRef.current = onTaskToggle; }, [onTaskToggle]);
  const onReadOnlyChecked = useCallback((node: ProseMirrorNode, checked: boolean) => {
    const current = editorRef.current;
    if (!current || !toggleRef.current || pendingRef.current) return false;
    let position = taskPositions.current.get(node);
    if (position === undefined) {
      current.state.doc.descendants((candidate, pos) => {
        if (candidate === node) position = pos;
      });
      if (position !== undefined) taskPositions.current.set(node, position);
    }
    if (position === undefined) return false;
    const currentNode = current.state.doc.nodeAt(position);
    if (currentNode?.type.name !== "taskItem") return false;
    const previous = current.getJSON();
    current.view.dispatch(current.state.tr.setNodeMarkup(position, undefined, { ...currentNode.attrs, checked }));
    pendingRef.current = true;
    void toggleRef.current(current.getJSON())
      .then((saved) => { if (!saved && !current.isDestroyed) current.commands.setContent(previous); })
      .catch(() => { if (!current.isDestroyed) current.commands.setContent(previous); })
      .finally(() => { pendingRef.current = false; });
    return true;
  }, []);
  const editor = useEditor(
    {
      // Tiptap stores this handler and invokes it on checkbox changes, never during render.
      // eslint-disable-next-line react-hooks/refs
      extensions: extensions(undefined, onReadOnlyChecked),
      content: normalized,
      editable: false,
      immediatelyRender: false,
      editorProps: { attributes: { class: cn("rich-text", size === "lg" && "rich-text-lg", className) } },
    },
    [typeof normalized === "string" ? normalized : JSON.stringify(normalized)],
  );
  useEffect(() => { editorRef.current = editor; }, [editor]);
  useEffect(() => {
    if (!editor) return;
    for (const input of editor.view.dom.querySelectorAll<HTMLInputElement>('ul[data-type="taskList"] input[type="checkbox"]')) {
      input.disabled = !onTaskToggle;
    }
  }, [editor, onTaskToggle]);
  if (!editor) {
    return <div className={cn("rich-text whitespace-pre-wrap", size === "lg" && "rich-text-lg", className)}>{plainText(content)}</div>;
  }
  return <EditorContent editor={editor} />;
}

function plainText(content: RichContent) {
  if (!content) return "";
  if (typeof content === "string") return content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const out: string[] = [];
  const walk = (n: JSONContent) => {
    if (n.text) out.push(n.text);
    n.content?.forEach(walk);
    if (n.type === "paragraph" || n.type === "heading") out.push("\n");
  };
  walk(content);
  return out.join("");
}

export function isRichEmpty(content: RichContent) {
  return !plainText(content).trim();
}
