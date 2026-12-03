export type CommentToken =
  | { kind: "text"; value: string }
  | { kind: "mention"; username: string; raw: string }
  | { kind: "task_link"; key: string; label: string; raw: string };

const TOKEN_RE =
  /(https?:\/\/[^\s<>\[\]()]+)|\[([^\]]+)\]\(\/tasks\/([A-Za-z][A-Za-z0-9]{1,9}-\d+)\)|(?<![A-Za-z0-9._%+-])@([A-Za-z0-9._-]*[A-Za-z0-9_-])|(?<![A-Za-z0-9/_:-])([A-Z][A-Z0-9]{1,9}-\d+)(?![A-Za-z0-9-])/g;

function pushText(tokens: CommentToken[], value: string) {
  if (!value) return;
  const last = tokens[tokens.length - 1];
  if (last?.kind === "text") {
    last.value += value;
  } else {
    tokens.push({ kind: "text", value });
  }
}

/** Splits comment/message plain text into safe renderable tokens (mentions, task links, and text). */
export function parseCommentTokens(text: string): CommentToken[] {
  if (!text) return [];
  const tokens: CommentToken[] = [];
  let lastIndex = 0;
  TOKEN_RE.lastIndex = 0;

  for (const match of text.matchAll(TOKEN_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      pushText(tokens, text.slice(lastIndex, idx));
    }
    const [raw, urlMatch, linkLabel, linkKey, mentionUser, bareKey] = match;
    if (urlMatch) {
      pushText(tokens, urlMatch);
    } else if (linkKey) {
      tokens.push({
        kind: "task_link",
        key: linkKey.toUpperCase(),
        label: linkLabel.trim() || linkKey.toUpperCase(),
        raw,
      });
    } else if (mentionUser) {
      tokens.push({
        kind: "mention",
        username: mentionUser,
        raw,
      });
    } else if (bareKey) {
      tokens.push({
        kind: "task_link",
        key: bareKey.toUpperCase(),
        label: bareKey.toUpperCase(),
        raw,
      });
    }
    lastIndex = idx + raw.length;
  }

  if (lastIndex < text.length) {
    pushText(tokens, text.slice(lastIndex));
  }
  return tokens;
}

/** Extracts deduplicated mentioned usernames (preserving first-seen casing). */
export function extractMentionUsernames(text: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tok of parseCommentTokens(text)) {
    if (tok.kind !== "mention") continue;
    const lower = tok.username.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    result.push(tok.username);
  }
  return result;
}

/** Detects an active @mention or #task trigger directly before the caret. */
export function detectTriggerToken(
  text: string,
  cursor: number,
): { trigger: "@" | "#"; start: number; query: string } | null {
  const safeCursor = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, safeCursor);
  let i = before.length - 1;
  while (i >= 0) {
    const ch = before[i];
    if (ch === "@" || ch === "#") {
      const prev = i > 0 ? before[i - 1] : "";
      const validBefore =
        ch === "@"
          ? !prev || !/[A-Za-z0-9._%+-]/.test(prev)
          : !prev || !/[A-Za-z0-9&;/#]/.test(prev);
      if (!validBefore) return null;
      const query = before.slice(i + 1);
      if (query.length > 40) return null;
      return { trigger: ch, start: i, query };
    }
    if (/\s|\0/.test(ch)) return null;
    i--;
  }
  return null;
}

/** Replaces [start, end) with `insertion` and returns the updated text and caret offset. */
export function insertTextAtRange(
  text: string,
  start: number,
  end: number,
  insertion: string,
): { next: string; cursor: number } {
  const safeStart = Math.max(0, Math.min(start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(end, text.length));
  const next = text.slice(0, safeStart) + insertion + text.slice(safeEnd);
  return { next, cursor: safeStart + insertion.length };
}

/**
 * Deduplicates comment notification recipients across priority tiers:
 * mentioned > replied-to parent author > task watchers (assignee/reviewer/creator).
 */
export function dedupeCommentNotificationRecipients(input: {
  actorId: number;
  mentionedUserIds: number[];
  replyAuthorId?: number | null;
  watcherIds: (number | null | undefined)[];
}): { mentioned: number[]; replied: number[]; commented: number[] } {
  const seen = new Set<number>([input.actorId]);
  const mentioned: number[] = [];
  for (const id of input.mentionedUserIds) {
    if (typeof id === "number" && id > 0 && !seen.has(id)) {
      seen.add(id);
      mentioned.push(id);
    }
  }
  const replied: number[] = [];
  if (typeof input.replyAuthorId === "number" && input.replyAuthorId > 0 && !seen.has(input.replyAuthorId)) {
    seen.add(input.replyAuthorId);
    replied.push(input.replyAuthorId);
  }
  const commented: number[] = [];
  for (const id of input.watcherIds) {
    if (typeof id === "number" && id > 0 && !seen.has(id)) {
      seen.add(id);
      commented.push(id);
    }
  }
  return { mentioned, replied, commented };
}

/** Converts stored comment text (with Markdown task links) into a clean single-line excerpt. */
export function formatCommentExcerpt(text: string, maxLen = 140): string {
  return text
    .replace(/\[([^\]]+)\]\(\/tasks\/[A-Za-z][A-Za-z0-9]{1,9}-\d+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export type CommentInlineJSON = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
};

export type CommentDocJSON = {
  type?: string;
  content?: Array<{ type?: string; content?: CommentInlineJSON[] }>;
};

/** Serializes a TipTap comment doc into plain text / Markdown tokens (@username, [label](/tasks/KEY)). */
export function serializeCommentDoc(doc: CommentDocJSON): string {
  const blocks = doc.content ?? [];
  return blocks
    .map((block) =>
      (block.content ?? [])
        .map((node) => {
          if (node.type === "text") return node.text ?? "";
          if (node.type === "hardBreak") return "\n";
          if (node.type === "commentMention") {
            const username = String(node.attrs?.username ?? "").trim();
            return username ? `@${username}` : "";
          }
          if (node.type === "commentTaskLink") {
            const key = String(node.attrs?.key ?? "").trim().toUpperCase();
            const label = String(node.attrs?.label ?? "").trim();
            if (!key) return "";
            return label && label !== key ? `[${label}](/tasks/${key})` : key;
          }
          return "";
        })
        .join(""),
    )
    .join("\n");
}

/** Deserializes stored comment text into a TipTap doc with highlighted mention and task-link atomic nodes. */
export function deserializeCommentDoc(
  text: string,
  users: Array<{ username: string; displayName: string }> = [],
): CommentDocJSON {
  const userMap = new Map(users.map((u) => [u.username.toLowerCase(), u.displayName]));
  const lines = text ? text.split(/\r?\n/) : [""];
  return {
    type: "doc",
    content: lines.map((line) => {
      const tokens = parseCommentTokens(line);
      const inline: CommentInlineJSON[] = tokens.map((tok) => {
        if (tok.kind === "text") return { type: "text", text: tok.value };
        if (tok.kind === "mention") {
          return {
            type: "commentMention",
            attrs: {
              username: tok.username,
              displayName: userMap.get(tok.username.toLowerCase()) ?? tok.username,
            },
          };
        }
        return {
          type: "commentTaskLink",
          attrs: { key: tok.key, label: tok.label },
        };
      });
      return inline.length ? { type: "paragraph", content: inline } : { type: "paragraph" };
    }),
  };
}
