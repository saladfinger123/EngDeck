import "server-only";
import { markdownToTiptap, sanitizeLinkHref } from "@/lib/markdown";

export { markdownToTiptap, sanitizeLinkHref };

type Mark = { type: string; attrs?: Record<string, unknown> };
type Node = {
  type?: string;
  text?: string;
  content?: Node[];
  attrs?: Record<string, unknown>;
  marks?: Mark[];
};

const BLOCKS = new Set(["paragraph", "heading", "listItem", "taskItem", "blockquote", "codeBlock", "horizontalRule"]);

/** Plain text of a Tiptap JSON document, used for search and previews. */
export function tiptapText(doc: unknown): string {
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n.type === "text" && n.text) out.push(n.text);
    if (n.type === "hardBreak") out.push("\n");
    n.content?.forEach(walk);
    if (n.type && BLOCKS.has(n.type)) out.push("\n");
  };
  if (doc && typeof doc === "object") walk(doc as Node);
  return out
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Plain text of stored rich-text HTML (or legacy plain text). */
export function htmlText(html: string | null | undefined): string {
  if (!html) return "";
  if (!html.trimStart().startsWith("<")) return html;
  return html
    .replace(/<(br|\/p|\/h\d|\/li|\/blockquote|\/pre)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function excerpt(text: string | null | undefined, max = 160) {
  const v = (text ?? "").replace(/\s+/g, " ").trim();
  return v.length > max ? `${v.slice(0, max)}…` : v;
}

function marksToMd(text: string, marks?: Mark[]): string {
  let out = text.replace(/([\\`*_[\]()])/g, "\\$1");
  if (!marks?.length) return out;
  const types = new Set(marks.map((m) => m.type));
  if (types.has("code")) out = `\`${text}\``;
  if (types.has("bold")) out = `**${out}**`;
  if (types.has("italic")) out = `*${out}*`;
  const link = marks.find((m) => m.type === "link");
  if (link?.attrs?.href) out = `[${out}](${String(link.attrs.href)})`;
  return out;
}

function inlineToMd(nodes: Node[] | undefined): string {
  if (!nodes?.length) return "";
  return nodes
    .map((n) => {
      if (n.type === "hardBreak") return "\n";
      if (n.type === "text") return marksToMd(n.text ?? "", n.marks);
      if (n.content) return inlineToMd(n.content);
      return "";
    })
    .join("");
}

/** TipTap JSON → Markdown for agent-friendly round-trips. */
export function tiptapToMarkdown(doc: unknown): string {
  if (!doc || typeof doc !== "object") return "";
  const root = doc as Node;
  const blocks = root.content ?? [];
  const out: string[] = [];

  const renderBlock = (n: Node, indent = ""): string => {
    switch (n.type) {
      case "heading": {
        const level = Math.min(3, Math.max(1, Number(n.attrs?.level ?? 1)));
        return `${"#".repeat(level)} ${inlineToMd(n.content)}`;
      }
      case "paragraph":
        return inlineToMd(n.content);
      case "blockquote":
        return (n.content ?? []).map((c) => `> ${renderBlock(c)}`).join("\n");
      case "codeBlock": {
        const lang = n.attrs?.language ? String(n.attrs.language) : "";
        const code = (n.content ?? []).map((c) => c.text ?? "").join("");
        return `\`\`\`${lang}\n${code}\n\`\`\``;
      }
      case "horizontalRule":
        return "---";
      case "bulletList":
        return (n.content ?? [])
          .map((item) => {
            const body = (item.content ?? []).map((c) => renderBlock(c)).join("\n");
            const [first, ...rest] = body.split("\n");
            return [`${indent}- ${first}`, ...rest.map((l) => `${indent}  ${l}`)].join("\n");
          })
          .join("\n");
      case "orderedList":
        return (n.content ?? [])
          .map((item, i) => {
            const body = (item.content ?? []).map((c) => renderBlock(c)).join("\n");
            const [first, ...rest] = body.split("\n");
            return [`${indent}${i + 1}. ${first}`, ...rest.map((l) => `${indent}   ${l}`)].join("\n");
          })
          .join("\n");
      case "taskList":
        return (n.content ?? [])
          .map((item) => {
            const checked = !!item.attrs?.checked;
            const body = (item.content ?? []).map((c) => renderBlock(c)).join("\n");
            const [first, ...rest] = body.split("\n");
            return [`${indent}- [${checked ? "x" : " "}] ${first}`, ...rest.map((l) => `${indent}  ${l}`)].join("\n");
          })
          .join("\n");
      case "image": {
        const src = String(n.attrs?.src ?? "");
        const alt = String(n.attrs?.alt ?? "");
        return src ? `![${alt}](${src})` : "";
      }
      default:
        return inlineToMd(n.content);
    }
  };

  for (const block of blocks) {
    const rendered = renderBlock(block);
    if (rendered.trim()) out.push(rendered);
  }
  return out.join("\n\n").trim();
}

function sanitizeTiptapNode(node: Node): Node | null {
  if (node.type === "image") {
    const src = typeof node.attrs?.src === "string" ? sanitizeLinkHref(node.attrs.src) : null;
    if (!src) return null;
    return { ...node, attrs: { ...node.attrs, src } };
  }

  let marks: Mark[] | undefined;
  if (Array.isArray(node.marks)) {
    const cleaned: Mark[] = [];
    for (const mark of node.marks) {
      if (!mark || typeof mark !== "object") continue;
      if (mark.type === "link") {
        const href = typeof mark.attrs?.href === "string" ? sanitizeLinkHref(mark.attrs.href) : null;
        if (!href) continue;
        cleaned.push({ ...mark, attrs: { ...mark.attrs, href } });
      } else {
        cleaned.push(mark);
      }
    }
    marks = cleaned.length ? cleaned : undefined;
  }

  const content = Array.isArray(node.content)
    ? node.content.flatMap((child) => {
        if (!child || typeof child !== "object") return [];
        const sanitized = sanitizeTiptapNode(child);
        return sanitized ? [sanitized] : [];
      })
    : undefined;

  const out: Node = { ...node };
  if (marks !== undefined) out.marks = marks;
  else delete out.marks;
  if (content !== undefined) out.content = content;
  return out;
}

/** Accept TipTap JSON, Markdown, or plain text and return a TipTap doc (or null). */
export function coerceTiptapContent(input: {
  content?: unknown;
  markdown?: string | null;
  contentText?: string | null;
}): { type: "doc"; content: Node[] } | null | undefined {
  if (input.content !== undefined) {
    if (input.content === null) return null;
    if (input.content && typeof input.content === "object" && (input.content as Node).type === "doc") {
      const sanitized = sanitizeTiptapNode(input.content as Node);
      return {
        ...(sanitized ?? {}),
        type: "doc",
        content: Array.isArray(sanitized?.content) ? sanitized.content : [],
      };
    }
    throw new Error("content must be a TipTap doc ({ type: \"doc\", ... })");
  }
  if (input.markdown !== undefined) {
    if (input.markdown === null || input.markdown === "") return null;
    return markdownToTiptap(input.markdown);
  }
  if (input.contentText !== undefined) {
    if (input.contentText === null || input.contentText === "") return null;
    return markdownToTiptap(input.contentText);
  }
  return undefined;
}
