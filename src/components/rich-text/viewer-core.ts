export type JSONContent = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: JSONContent[];
  marks?: {
    type: string;
    attrs?: Record<string, unknown>;
    [key: string]: unknown;
  }[];
  text?: string;
  [key: string]: unknown;
};

export type RichContent = string | JSONContent | null | undefined;
export type RichValue = { html: string; json: JSONContent; text: string; empty: boolean };
export type ImageUploader = (file: File) => Promise<{ url: string; alt?: string }>;

export type HtmlTextNode = { type: "text"; text: string };
export type HtmlElementNode = { type: "element"; tag: string; attrs: Record<string, string>; children: HtmlNode[] };
export type HtmlNode = HtmlTextNode | HtmlElementNode;

const ALLOWED_HREF_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const ALLOWED_IMG_PROTOCOLS = new Set(["http:", "https:"]);
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

/** Allow only relative paths (`/` or `#`, excluding `//`) and http(s)/mailto URLs. */
export function sanitizeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed)) return null;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\") || trimmed.startsWith("\\")) return null;
  if (trimmed.startsWith("/") || trimmed.startsWith("#")) return trimmed;
  try {
    const parsed = new URL(trimmed, "https://local.invalid");
    return ALLOWED_HREF_PROTOCOLS.has(parsed.protocol) ? trimmed : null;
  } catch {
    return null;
  }
}

/** Allow only relative `/` paths (excluding `//`) and http(s) image URLs. */
export function sanitizeImageSrc(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed)) return null;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\") || trimmed.startsWith("\\") || trimmed.startsWith("#")) return null;
  if (trimmed.startsWith("/")) return trimmed;
  try {
    const parsed = new URL(trimmed, "https://local.invalid");
    return ALLOWED_IMG_PROTOCOLS.has(parsed.protocol) ? trimmed : null;
  } catch {
    return null;
  }
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  ndash: "\u2013",
  mdash: "\u2014",
  hellip: "\u2026",
  copy: "\u00a9",
  reg: "\u00ae",
};

export function decodeHtmlEntities(input: string): string {
  if (!input.includes("&")) return input;
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const isHex = entity[1] === "x" || entity[1] === "X";
      const cp = Number.parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return "\ufffd";
      return String.fromCodePoint(cp);
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

const STRIP_CONTENT_TAGS = new Set(["script", "style", "iframe", "object", "embed", "noscript", "template", "svg", "math"]);
const VOID_TAGS = new Set(["br", "hr", "img", "input"]);
const ALLOWED_TAGS = new Set([
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote",
  "pre", "code", "hr", "br", "strong", "b", "em", "i", "u", "s", "del", "strike",
  "a", "img", "div", "span", "label", "input",
  "table", "thead", "tbody", "tr", "th", "td",
]);

function findTagEnd(html: string, start: number): number {
  let quote: string | null = null;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

function sanitizeAttrs(tag: string, rawAttrs: string): Record<string, string> | null {
  const raw: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(rawAttrs))) {
    const name = m[1].toLowerCase();
    if (name.startsWith("on") || name === "style") continue;
    raw[name] = decodeHtmlEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  const attrs: Record<string, string> = {};
  if (tag === "a") {
    const href = raw.href !== undefined ? sanitizeHref(raw.href) : null;
    if (href) {
      attrs.href = href;
      attrs.target = "_blank";
      attrs.rel = "noopener noreferrer nofollow";
    }
  } else if (tag === "img") {
    const src = raw.src !== undefined ? sanitizeImageSrc(raw.src) : null;
    if (!src) return null;
    attrs.src = src;
    if (raw.alt !== undefined) attrs.alt = raw.alt;
    if (raw.title) attrs.title = raw.title;
  } else if (tag === "ul" && raw["data-type"] === "taskList") {
    attrs["data-type"] = "taskList";
  } else if (tag === "li" && raw["data-type"] === "taskItem") {
    attrs["data-type"] = "taskItem";
    if (raw["data-checked"] === "true" || raw["data-checked"] === "false") attrs["data-checked"] = raw["data-checked"];
  } else if (tag === "ol" && raw.start && /^\d+$/.test(raw.start)) {
    attrs.start = raw.start;
  } else if (tag === "input") {
    if (raw.type?.toLowerCase() !== "checkbox") return null;
    attrs.type = "checkbox";
    if ("checked" in raw) attrs.checked = "true";
    attrs.disabled = "true";
  } else if (tag === "code" && raw.class) {
    const lang = raw.class.split(/\s+/).find((c) => /^language-[a-z0-9_-]+$/i.test(c));
    if (lang) attrs.class = lang;
  } else if (tag === "td" || tag === "th") {
    if (raw.colspan && /^\d+$/.test(raw.colspan) && Number(raw.colspan) >= 1 && Number(raw.colspan) <= 50) {
      attrs.colspan = raw.colspan;
    }
    if (raw.rowspan && /^\d+$/.test(raw.rowspan) && Number(raw.rowspan) >= 1 && Number(raw.rowspan) <= 50) {
      attrs.rowspan = raw.rowspan;
    }
  }
  return attrs;
}

/** Pure JS HTML tokenizer/sanitizer returning an AST of allowlisted elements and decoded text nodes. */
export function parseHtmlToNodes(html: string): HtmlNode[] {
  const root: HtmlNode[] = [];
  const stack: { tag: string; children: HtmlNode[] }[] = [];
  const target = () => (stack.length ? stack[stack.length - 1].children : root);
  const pushText = (raw: string) => {
    if (!raw) return;
    target().push({ type: "text", text: decodeHtmlEntities(raw) });
  };

  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      pushText(html.slice(i));
      break;
    }
    if (lt > i) pushText(html.slice(i, lt));

    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end === -1 ? html.length : end + 3;
      continue;
    }

    const tagMatch = /^<\/?([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(lt));
    if (!tagMatch) {
      pushText("<");
      i = lt + 1;
      continue;
    }

    const end = findTagEnd(html, lt + tagMatch[0].length);
    if (end === -1) {
      // Unclosed tag: drop if it opens a dangerous element, otherwise keep literal text.
      if (!STRIP_CONTENT_TAGS.has(tagMatch[1].toLowerCase())) pushText(html.slice(lt));
      break;
    }

    const isClose = html[lt + 1] === "/";
    const tag = tagMatch[1].toLowerCase();
    const rawInside = html.slice(lt + tagMatch[0].length, end);
    const selfClosing = !isClose && rawInside.trimEnd().endsWith("/");
    i = end + 1;

    if (isClose) {
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].tag === tag) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    if (STRIP_CONTENT_TAGS.has(tag)) {
      if (!selfClosing) {
        const closeRe = new RegExp(`</${tag}\\s*>`, "i");
        const closeMatch = closeRe.exec(html.slice(i));
        i = closeMatch ? i + closeMatch.index + closeMatch[0].length : html.length;
      }
      continue;
    }

    if (!ALLOWED_TAGS.has(tag)) continue;

    const attrsRaw = selfClosing ? rawInside.replace(/\/\s*$/, "") : rawInside;
    const attrs = sanitizeAttrs(tag, attrsRaw);
    if (!attrs) continue;

    const el: HtmlElementNode = { type: "element", tag, attrs, children: [] };
    target().push(el);
    if (!VOID_TAGS.has(tag) && !selfClosing) {
      stack.push({ tag, children: el.children });
    }
  }
  return root;
}

/** Pure immutable helper returning a new doc with the taskItem at `path` toggled. */
export function toggleTaskItemInDoc(doc: JSONContent, path: number[], checked: boolean): JSONContent {
  if (!path.length || !Array.isArray(doc.content)) return doc;
  const [idx, ...rest] = path;
  if (idx < 0 || idx >= doc.content.length) return doc;
  const child = doc.content[idx];
  if (!child) return doc;

  let updatedChild: JSONContent;
  if (rest.length === 0) {
    if (child.type !== "taskItem") return doc;
    updatedChild = {
      ...child,
      attrs: { ...(child.attrs ?? {}), checked },
    };
  } else {
    updatedChild = toggleTaskItemInDoc(child, rest, checked);
    if (updatedChild === child) return doc;
  }

  const nextContent = doc.content.slice();
  nextContent[idx] = updatedChild;
  return { ...doc, content: nextContent };
}

function hasHtmlContent(nodes: HtmlNode[]): boolean {
  for (const node of nodes) {
    if (node.type === "text") {
      if (node.text.replace(/\u00a0/g, " ").trim()) return true;
    } else {
      if (node.tag === "img" && node.attrs.src) return true;
      if (hasHtmlContent(node.children)) return true;
    }
  }
  return false;
}

function hasJsonContent(node: JSONContent): boolean {
  if (node.type === "text" && node.text?.trim()) return true;
  if (node.type === "image" && typeof node.attrs?.src === "string" && sanitizeImageSrc(node.attrs.src)) return true;
  return Array.isArray(node.content) && node.content.some(hasJsonContent);
}

export function isRichEmpty(content: RichContent): boolean {
  if (!content) return true;
  if (typeof content === "string") {
    if (!content.trim()) return true;
    if (content.trimStart().startsWith("<")) {
      return !hasHtmlContent(parseHtmlToNodes(content));
    }
    return false;
  }
  return !hasJsonContent(content);
}
