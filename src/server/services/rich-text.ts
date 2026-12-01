import "server-only";
import { markdownToTiptap, sanitizeLinkHref, tiptapText, tiptapToMarkdown } from "@/lib/markdown";
import { ApiError } from "../errors";

const MAX_TIPTAP_DEPTH = 64;

export { markdownToTiptap, sanitizeLinkHref, tiptapText, tiptapToMarkdown };

type Mark = { type: string; attrs?: Record<string, unknown> };
type Node = {
  type?: string;
  text?: string;
  content?: Node[];
  attrs?: Record<string, unknown>;
  marks?: Mark[];
};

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

function sanitizeTiptapNode(node: Node, depth = 0): Node | null {
  if (depth > MAX_TIPTAP_DEPTH) {
    throw new ApiError("validation_failed", "Document structure exceeds maximum nesting depth");
  }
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
        const sanitized = sanitizeTiptapNode(child, depth + 1);
        return sanitized ? [sanitized] : [];
      })
    : undefined;

  const out: Node = { ...node };
  if (out.attrs !== undefined && (typeof out.attrs !== "object" || out.attrs === null || Array.isArray(out.attrs))) {
    delete out.attrs;
  }
  if (marks !== undefined) out.marks = marks;
  else delete out.marks;
  if (content !== undefined) out.content = content;
  else delete out.content;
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
