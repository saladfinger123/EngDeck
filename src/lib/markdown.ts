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
  const re = /(\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    if (m.index > last) out.push(textNode(raw.slice(last, m.index)));
    const token = m[0];
    if (token.startsWith("**")) out.push(textNode(token.slice(2, -2), [{ type: "bold" }]));
    else if (token.startsWith("~~")) out.push(textNode(token.slice(2, -2), [{ type: "strike" }]));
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

function splitTableRow(raw: string): string[] {
  let s = raw.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (s[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += s[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isTableSeparatorLine(line: string): boolean {
  if (!line || !line.includes("-")) return false;
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function isTableStart(lines: string[], idx: number): boolean {
  if (idx + 1 >= lines.length) return false;
  const header = lines[idx];
  const sep = lines[idx + 1];
  if (!header.includes("|") || !sep.includes("|")) return false;
  const hCells = splitTableRow(header);
  const sCells = splitTableRow(sep);
  return hCells.length >= 1 && sCells.length === hCells.length && isTableSeparatorLine(sep);
}

function buildTableRow(cells: string[], colCount: number, cellType: "tableHeader" | "tableCell"): Node {
  const normalized: Node[] = [];
  for (let c = 0; c < colCount; c++) {
    const text = cells[c] ?? "";
    normalized.push({
      type: cellType,
      attrs: { colspan: 1, rowspan: 1, colwidth: null },
      content: [para(text)],
    });
  }
  return { type: "tableRow", content: normalized };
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

    if (isTableStart(lines, i)) {
      pushList();
      const headerCells = splitTableRow(lines[i]);
      const colCount = headerCells.length;
      const rows: Node[] = [buildTableRow(headerCells, colCount, "tableHeader")];
      i += 2; // skip header + separator
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(buildTableRow(splitTableRow(lines[i]), colCount, "tableCell"));
        i++;
      }
      content.push({ type: "table", content: rows });
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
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
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|```|---+$)/.test(lines[i]) &&
      !isTableStart(lines, i)
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    content.push(para(paraLines.join("\n").replace(/\n/g, " ")));
  }

  pushList();
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

const TEXT_BLOCKS = new Set([
  "paragraph",
  "heading",
  "listItem",
  "taskItem",
  "blockquote",
  "codeBlock",
  "horizontalRule",
  "tableRow",
]);

/** Plain text of a Tiptap JSON document, used for search and previews. */
export function tiptapText(doc: unknown): string {
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n.type === "text" && n.text) out.push(n.text);
    if (n.type === "hardBreak") out.push("\n");
    if (n.type === "tableCell" || n.type === "tableHeader") {
      const cellParts: string[] = [];
      const walkCell = (c: Node) => {
        if (c.type === "text" && c.text) cellParts.push(c.text);
        if (c.type === "hardBreak") cellParts.push(" ");
        c.content?.forEach(walkCell);
        if (c.type === "paragraph") cellParts.push(" ");
      };
      n.content?.forEach(walkCell);
      out.push(cellParts.join("").trim(), " ");
      return;
    }
    n.content?.forEach(walk);
    if (n.type && TEXT_BLOCKS.has(n.type)) out.push("\n");
  };
  if (doc && typeof doc === "object") walk(doc as Node);
  return out
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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

/** TipTap JSON → Markdown for agent-friendly round-trips (including GFM tables). */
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
      case "table": {
        const rows = (n.content ?? []).filter((r) => r.type === "tableRow");
        if (!rows.length) return "";
        const formatCell = (cell: Node) =>
          (cell.content ?? [])
            .map((c) => renderBlock(c))
            .join(" ")
            .replace(/\s*\n\s*/g, " ")
            .replace(/\|/g, "\\|")
            .trim();
        const matrix = rows.map((r) => (r.content ?? []).map(formatCell));
        const colCount = Math.max(...matrix.map((r) => r.length), 1);
        const padRow = (r: string[]) => Array.from({ length: colCount }, (_, i) => r[i] ?? "");
        const header = padRow(matrix[0]);
        const sep = Array.from({ length: colCount }, () => "---");
        const body = matrix.slice(1).map(padRow);
        const toLine = (r: string[]) => `| ${r.join(" | ")} |`;
        return [toLine(header), toLine(sep), ...body.map(toLine)].join("\n");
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
function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function marksToHtml(text: string, marks?: Mark[]): string {
  let out = escapeHtml(text);
  if (!marks?.length) return out;
  for (const mark of marks) {
    if (!mark) continue;
    switch (mark.type) {
      case "code":
        out = `<code>${out}</code>`;
        break;
      case "bold":
        out = `<strong>${out}</strong>`;
        break;
      case "italic":
        out = `<em>${out}</em>`;
        break;
      case "underline":
        out = `<u>${out}</u>`;
        break;
      case "strike":
        out = `<s>${out}</s>`;
        break;
      case "link": {
        const rawHref = typeof mark.attrs?.href === "string" ? mark.attrs.href : "";
        const href = sanitizeLinkHref(rawHref);
        if (href) {
          out = `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">${out}</a>`;
        }
        break;
      }
      default:
        break;
    }
  }
  return out;
}

function renderHtmlChildren(nodes: Node[] | undefined): string {
  if (!nodes?.length) return "";
  return nodes.map(renderHtmlNode).join("");
}

function renderHtmlNode(node: Node): string {
  if (!node || typeof node !== "object") return "";
  switch (node.type) {
    case "doc":
      return renderHtmlChildren(node.content);
    case "text":
      return marksToHtml(node.text ?? "", node.marks);
    case "hardBreak":
      return "<br>";
    case "paragraph":
      return `<p>${renderHtmlChildren(node.content)}</p>`;
    case "heading": {
      const rawLevel = Number(node.attrs?.level ?? 1);
      const level = Number.isFinite(rawLevel) ? Math.min(6, Math.max(1, Math.trunc(rawLevel))) : 1;
      return `<h${level}>${renderHtmlChildren(node.content)}</h${level}>`;
    }
    case "bulletList":
      return `<ul>${renderHtmlChildren(node.content)}</ul>`;
    case "orderedList": {
      const start = Number(node.attrs?.start);
      const startAttr = Number.isInteger(start) && start > 1 ? ` start="${start}"` : "";
      return `<ol${startAttr}>${renderHtmlChildren(node.content)}</ol>`;
    }
    case "listItem":
      return `<li>${renderHtmlChildren(node.content)}</li>`;
    case "taskList":
      return `<ul data-type="taskList">${renderHtmlChildren(node.content)}</ul>`;
    case "taskItem": {
      const checked = Boolean(node.attrs?.checked);
      return `<li data-type="taskItem" data-checked="${checked ? "true" : "false"}"><label><input type="checkbox"${checked ? ' checked="checked"' : ""} disabled="disabled"></label><div>${renderHtmlChildren(node.content)}</div></li>`;
    }
    case "blockquote":
      return `<blockquote>${renderHtmlChildren(node.content)}</blockquote>`;
    case "codeBlock": {
      const rawLang = typeof node.attrs?.language === "string" ? node.attrs.language.trim() : "";
      const langAttr = /^[a-z0-9_-]+$/i.test(rawLang) ? ` class="language-${escapeHtml(rawLang)}"` : "";
      const code = (node.content ?? []).map((c) => c.text ?? "").join("");
      return `<pre><code${langAttr}>${escapeHtml(code)}</code></pre>`;
    }
    case "horizontalRule":
      return "<hr>";
    case "image": {
      const rawSrc = typeof node.attrs?.src === "string" ? node.attrs.src : "";
      const src = sanitizeLinkHref(rawSrc);
      if (!src || src.startsWith("#") || src.toLowerCase().startsWith("mailto:")) return "";
      const alt = typeof node.attrs?.alt === "string" ? escapeHtml(node.attrs.alt) : "";
      const title = typeof node.attrs?.title === "string" && node.attrs.title.trim() ? ` title="${escapeHtml(node.attrs.title)}"` : "";
      return `<img src="${escapeHtml(src)}" alt="${alt}"${title}>`;
    }
    case "table": {
      const rows = (node.content ?? []).filter((r) => r.type === "tableRow");
      if (!rows.length) return "";
      const isHeaderRow = (r: Node) => Boolean(r.content?.length) && r.content!.every((c) => c.type === "tableHeader");
      const headRows: Node[] = [];
      let idx = 0;
      while (idx < rows.length && isHeaderRow(rows[idx])) {
        headRows.push(rows[idx]);
        idx++;
      }
      const bodyRows = rows.slice(idx);
      const thead = headRows.length ? `<thead>${headRows.map(renderHtmlNode).join("")}</thead>` : "";
      const tbody = bodyRows.length ? `<tbody>${bodyRows.map(renderHtmlNode).join("")}</tbody>` : "";
      return `<table>${thead}${tbody}</table>`;
    }
    case "tableRow":
      return `<tr>${renderHtmlChildren(node.content)}</tr>`;
    case "tableHeader":
    case "tableCell": {
      const tag = node.type === "tableHeader" ? "th" : "td";
      const colspan = Number(node.attrs?.colspan);
      const rowspan = Number(node.attrs?.rowspan);
      const attrs =
        (Number.isInteger(colspan) && colspan > 1 && colspan <= 50 ? ` colspan="${colspan}"` : "") +
        (Number.isInteger(rowspan) && rowspan > 1 && rowspan <= 50 ? ` rowspan="${rowspan}"` : "");
      return `<${tag}${attrs}>${renderHtmlChildren(node.content)}</${tag}>`;
    }
    default:
      return renderHtmlChildren(node.content);
  }
}

/** Pure isomorphic TipTap JSON -> sanitized whitelist HTML converter. */
export function tiptapToHtml(doc: unknown): string {
  if (!doc || typeof doc !== "object") return "";
  return renderHtmlNode(doc as Node);
}

/** Converts Markdown into sanitized whitelist HTML via markdownToTiptap. */
export function markdownToHtml(md: string): string {
  if (!md || !md.trim()) return "";
  return tiptapToHtml(markdownToTiptap(md));
}
