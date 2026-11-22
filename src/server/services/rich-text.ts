import "server-only";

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

const ALLOWED_HREF_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/** Allow only relative paths (`/` or `#`, excluding `//`) and http(s)/mailto URLs. */
export function sanitizeLinkHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\") || trimmed.startsWith("\\")) return null;
  if (trimmed.startsWith("/") || trimmed.startsWith("#")) return trimmed;
  try {
    const parsed = new URL(trimmed, "https://local.invalid");
    return ALLOWED_HREF_PROTOCOLS.has(parsed.protocol) ? trimmed : null;
  } catch {
    return null;
  }
}

function textNode(text: string, marks?: Mark[]): Node {
  return marks?.length ? { type: "text", text, marks } : { type: "text", text };
}

/** Inline Markdown → TipTap text nodes (bold, italic, code, links). */
function parseInline(raw: string): Node[] {
  const out: Node[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    if (m.index > last) out.push(textNode(raw.slice(last, m.index)));
    const token = m[0];
    if (token.startsWith("**")) out.push(textNode(token.slice(2, -2), [{ type: "bold" }]));
    else if (token.startsWith("*")) out.push(textNode(token.slice(1, -1), [{ type: "italic" }]));
    else if (token.startsWith("`")) out.push(textNode(token.slice(1, -1), [{ type: "code" }]));
    else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)!;
      const href = sanitizeLinkHref(link[2]);
      out.push(href ? textNode(link[1], [{ type: "link", attrs: { href } }]) : textNode(link[1]));
    }
    last = m.index + token.length;
  }
  if (last < raw.length) out.push(textNode(raw.slice(last)));
  return out.length ? out : [];
}

function para(line: string): Node {
  const content = parseInline(line);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}

type ListKind = "bulletList" | "orderedList" | "taskList";

function flushList(kind: ListKind | null, items: Node[]): Node | null {
  if (!kind || !items.length) return null;
  return { type: kind, content: items };
}

/**
 * Convert a Markdown (or plain-text) string into a TipTap JSON document.
 * Supports headings, paragraphs, bullet/ordered/check lists, blockquotes,
 * fenced code, horizontal rules, and inline bold/italic/code/links.
 */
export function markdownToTiptap(md: string): { type: "doc"; content: Node[] } {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const content: Node[] = [];
  let listKind: ListKind | null = null;
  let listItems: Node[] = [];
  let i = 0;

  const pushList = () => {
    const node = flushList(listKind, listItems);
    if (node) content.push(node);
    listKind = null;
    listItems = [];
  };

  while (i < lines.length) {
    const line = lines[i];

    if (/^```/.test(line)) {
      pushList();
      const lang = line.slice(3).trim() || null;
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) {
        body.push(lines[i]);
        i++;
      }
      content.push({
        type: "codeBlock",
        attrs: { language: lang },
        content: body.length ? [{ type: "text", text: body.join("\n") }] : undefined,
      });
      i++;
      continue;
    }

    if (/^---+$/.test(line.trim()) || /^\*\*\*+$/.test(line.trim())) {
      pushList();
      content.push({ type: "horizontalRule" });
      i++;
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      pushList();
      const level = heading[1].length;
      const inner = parseInline(heading[2]);
      content.push({ type: "heading", attrs: { level }, content: inner.length ? inner : undefined });
      i++;
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      pushList();
      const quotes: string[] = [quote[1]];
      i++;
      while (i < lines.length) {
        const q = /^>\s?(.*)$/.exec(lines[i]);
        if (!q) break;
        quotes.push(q[1]);
        i++;
      }
      content.push({ type: "blockquote", content: quotes.map((q) => para(q)) });
      continue;
    }

    const task = /^(\s*)[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (task) {
      if (listKind !== "taskList") {
        pushList();
        listKind = "taskList";
      }
      const checked = /x/i.test(task[2]);
      const inner = parseInline(task[3]);
      listItems.push({
        type: "taskItem",
        attrs: { checked },
        content: [{ type: "paragraph", content: inner.length ? inner : undefined }],
      });
      i++;
      continue;
    }

    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      if (listKind !== "bulletList") {
        pushList();
        listKind = "bulletList";
      }
      const inner = parseInline(bullet[2]);
      listItems.push({
        type: "listItem",
        content: [{ type: "paragraph", content: inner.length ? inner : undefined }],
      });
      i++;
      continue;
    }

    const ordered = /^(\s*)\d+[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      if (listKind !== "orderedList") {
        pushList();
        listKind = "orderedList";
      }
      const inner = parseInline(ordered[2]);
      listItems.push({
        type: "listItem",
        content: [{ type: "paragraph", content: inner.length ? inner : undefined }],
      });
      i++;
      continue;
    }

    if (!line.trim()) {
      pushList();
      i++;
      continue;
    }

    pushList();
    const paraLines = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|[-*+]\s|\d+[.)]\s|>|```|---+$)/.test(lines[i])) {
      paraLines.push(lines[i]);
      i++;
    }
    content.push(para(paraLines.join("\n").replace(/\n/g, " ")));
  }

  pushList();
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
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
