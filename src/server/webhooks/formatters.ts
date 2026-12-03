import type { FieldChange, WebhookFormat } from "@/db/schema";
import type { WebhookPayload } from "./dispatch";

export type FormattableWebhookPayload = WebhookPayload & { deliveryId?: number };

type CardTemplate = "blue" | "turquoise" | "orange";

type DigestItemLike = {
  key?: unknown;
  title?: unknown;
  assignee?: unknown;
  dueDate?: unknown;
  nextFollowUpDate?: unknown;
  waitingOn?: unknown;
  waitingDays?: unknown;
  waitingSlaLevel?: unknown;
};

type StructuredMessage = {
  headerTitle: string;
  wecomHeader: string;
  bodyLines: string[];
  footerText: string;
  template: CardTemplate;
};

const MAX_MARKDOWN_CHARS = 3800;

function clip(text: string, max = 240): string {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
}

function formatChangeValue(value: unknown): string {
  if (value == null) return "-";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return clip(String(value), 80);
  }
  if (Array.isArray(value)) {
    return clip(value.map(formatChangeValue).join(", "), 80) || "[]";
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const k of ["label", "name", "title", "key"]) {
      if (typeof obj[k] === "string" && obj[k]) return clip(obj[k] as string, 80);
    }
    return clip(JSON.stringify(value), 80);
  }
  return clip(String(value), 80);
}

function formatEntityRef(entity: WebhookPayload["entity"]): string {
  const base = entity.key ? entity.key : `${entity.type}#${entity.id}`;
  return entity.title ? `${base} · ${clip(entity.title, 100)}` : base;
}

function extractMetaSummary(meta: Record<string, unknown> | null): string | null {
  if (!meta) return null;
  for (const key of ["summary", "message", "excerpt", "comment", "reason", "changeNote", "title"]) {
    const val = meta[key];
    if (typeof val === "string" && val.trim()) return clip(val, 220);
  }
  return null;
}

function pickCardTemplate(event: string): CardTemplate {
  if (event.endsWith(".deleted") || event.endsWith(".rejected") || event.endsWith(".archived")) {
    return "orange";
  }
  if (
    event === "ping" ||
    event.endsWith(".created") ||
    event.endsWith(".restored") ||
    event.endsWith(".accepted") ||
    event.endsWith(".applied") ||
    event.endsWith(".closure_recorded")
  ) {
    return "turquoise";
  }
  return "blue";
}

function asDigestList(raw: unknown): DigestItemLike[] {
  return Array.isArray(raw) ? (raw as DigestItemLike[]) : [];
}

function asCount(raw: unknown): number {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
}

function buildDigestMessage(payload: FormattableWebhookPayload): StructuredMessage {
  const meta = (payload.meta ?? {}) as Record<string, unknown>;
  const date = typeof meta.date === "string" ? meta.date : payload.occurredAt.slice(0, 10);
  const timeZone = typeof meta.timeZone === "string" ? meta.timeZone : null;
  const counts = (meta.counts ?? {}) as Record<string, unknown>;
  const overdueCount = asCount(counts.overdue);
  const followUpCount = asCount(counts.followUpDue);
  const waitingCount = asCount(counts.waiting);
  const waitingWarn = asCount(counts.waitingWarn);
  const waitingEscalate = asCount(counts.waitingEscalate);

  const scope = payload.project ? `[${payload.project.key}] ${payload.project.name}` : "All Projects";
  const agentTag = payload.viaAgent ? " · via Agent" : "";
  const headerTitle = `EngDeck Daily Digest (${date})${payload.project ? ` · ${payload.project.key}` : ""}`;
  const wecomHeader = `### [EngDeck] Daily Digest (${date})${agentTag}`;

  const bodyLines: string[] = [
    `> Scope: **${scope}**${timeZone ? ` (${timeZone})` : ""}`,
    `> Overdue: **${overdueCount}** | Follow-up Due: **${followUpCount}** | Waiting: **${waitingCount}** (Warn ${waitingWarn}, Escalate ${waitingEscalate})`,
  ];

  const appendItems = (heading: string, items: DigestItemLike[], fmt: (item: DigestItemLike) => string) => {
    if (!items.length) return;
    bodyLines.push(`**${heading}**`);
    for (const item of items.slice(0, 5)) {
      const key = typeof item.key === "string" ? item.key : "";
      const title = typeof item.title === "string" ? clip(item.title, 70) : "";
      bodyLines.push(`- ${key ? `**${key}** ` : ""}${title}${fmt(item)}`);
    }
  };

  appendItems("Overdue", asDigestList(meta.overdue), (item) => {
    const due = typeof item.dueDate === "string" ? ` · due ${item.dueDate}` : "";
    const who = typeof item.assignee === "string" ? ` · ${item.assignee}` : "";
    return `${due}${who}`;
  });
  appendItems("Follow-up Due", asDigestList(meta.followUpDue), (item) =>
    typeof item.nextFollowUpDate === "string" ? ` · next ${item.nextFollowUpDate}` : "",
  );
  appendItems("Waiting", asDigestList(meta.waiting), (item) => {
    const on = typeof item.waitingOn === "string" && item.waitingOn ? ` · on ${item.waitingOn}` : "";
    const days = typeof item.waitingDays === "number" ? ` (${item.waitingDays}d` : "";
    const sla = typeof item.waitingSlaLevel === "string" && days ? `, ${item.waitingSlaLevel})` : days ? ")" : "";
    return `${on}${days}${sla}`;
  });

  const template: CardTemplate = overdueCount > 0 || waitingEscalate > 0 ? "orange" : "blue";
  const footerText = `${payload.event}${payload.viaAgent ? " · via Agent" : ""} · ${payload.occurredAt}`;
  return { headerTitle, wecomHeader, bodyLines, footerText, template };
}

function buildStandardMessage(payload: FormattableWebhookPayload): StructuredMessage {
  const agentTag = payload.viaAgent ? " [via Agent]" : "";
  const projectRef = payload.project ? ` · ${payload.project.key}` : "";
  const headerTitle = `[EngDeck] ${payload.event}${projectRef}${payload.viaAgent ? " (via Agent)" : ""}`;
  const wecomHeader = `### [EngDeck] ${payload.event}${agentTag}`;

  const bodyLines: string[] = [];
  if (payload.project) {
    bodyLines.push(`> Project: **${payload.project.key}** ${payload.project.name}`);
  }
  bodyLines.push(`> Target: **${formatEntityRef(payload.entity)}**`);

  if (payload.actor) {
    bodyLines.push(
      `> Actor: ${payload.actor.displayName} (@${payload.actor.username})${payload.viaAgent ? " · via Agent" : ""}`,
    );
  } else if (payload.viaAgent) {
    bodyLines.push(`> Actor: via Agent`);
  }

  const summary = extractMetaSummary(payload.meta);
  if (summary) {
    bodyLines.push(`> Summary: ${summary}`);
  }

  const changes: FieldChange[] = Array.isArray(payload.changes) ? payload.changes : [];
  if (changes.length > 0) {
    bodyLines.push(`**Changes (${changes.length})**`);
    for (const c of changes.slice(0, 8)) {
      bodyLines.push(`- **${c.field}**: \`${formatChangeValue(c.from)}\` -> \`${formatChangeValue(c.to)}\``);
    }
    if (changes.length > 8) {
      bodyLines.push(`- ...and ${changes.length - 8} more`);
    }
  }

  const footerText = `${payload.event}${payload.viaAgent ? " · via Agent" : ""} · ${payload.occurredAt}`;
  return {
    headerTitle,
    wecomHeader,
    bodyLines,
    footerText,
    template: pickCardTemplate(payload.event),
  };
}

function truncateMarkdown(lines: string[]): string {
  const text = lines.join("\n");
  return text.length > MAX_MARKDOWN_CHARS ? `${text.slice(0, MAX_MARKDOWN_CHARS - 4)}\n...` : text;
}

/**
 * Formats a webhook payload for the target integration format (`generic_json`,
 * `wecom_markdown`, or `feishu_card`) right before HTTP transmission and HMAC signing.
 */
export function formatWebhookDeliveryBody(format: WebhookFormat, payload: FormattableWebhookPayload): string {
  if (format === "generic_json") {
    return JSON.stringify(payload);
  }

  const structured =
    payload.event === "task.daily_digest" ? buildDigestMessage(payload) : buildStandardMessage(payload);

  if (format === "wecom_markdown") {
    const content = truncateMarkdown([structured.wecomHeader, ...structured.bodyLines, `> Time: ${payload.occurredAt}`]);
    return JSON.stringify({
      msgtype: "markdown",
      markdown: { content },
    });
  }

  if (format === "feishu_card") {
    const content = truncateMarkdown(structured.bodyLines);
    return JSON.stringify({
      msg_type: "interactive",
      card: {
        header: {
          title: { tag: "plain_text", content: structured.headerTitle },
          template: structured.template,
        },
        elements: [
          { tag: "markdown", content },
          {
            tag: "note",
            elements: [{ tag: "plain_text", content: structured.footerText }],
          },
        ],
      },
    });
  }

  return JSON.stringify(payload);
}
