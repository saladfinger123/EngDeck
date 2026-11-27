type Mark = { type: string; attrs?: Record<string, unknown> };
type Node = {
  type?: string;
  text?: string;
  content?: Node[];
  attrs?: Record<string, unknown>;
  marks?: Mark[];
};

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

/** Inline Markdown -> TipTap text nodes (bold, italic, code, links). */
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
