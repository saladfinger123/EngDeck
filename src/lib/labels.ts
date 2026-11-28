type MetaItem = { key?: string | null; name?: string | null; label?: string; isSystem?: boolean | null };
type LooseTranslator = { (key: string): string; has(key: string): boolean };

/**
 * System statuses / types / priorities are translated by key; custom ones
 * show the name an admin gave them.
 */
export function metaLabel(t: unknown, kind: "status" | "type" | "priority", item: MetaItem | null | undefined) {
  if (!item) return "";
  const tr = t as LooseTranslator;
  const k = item.key ? `${kind}.${item.key}` : null;
  if (k && item.isSystem !== false && tr.has(k)) return tr(k);
  return item.name ?? item.label ?? "";
}

export function initials(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  if (trimmed.endsWith("管理员")) return "管理";
  if (/[\u4e00-\u9fff]/.test(trimmed)) return trimmed.slice(-2);
  const parts = trimmed.split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : trimmed.slice(0, 2)).toUpperCase();
}

/** Calendar-day difference between a `YYYY-MM-DD` date and today (local). */
export function daysFromToday(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const now = new Date();
  const targetUtc = Date.UTC(y, m - 1, d);
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((targetUtc - todayUtc) / 86400_000);
}

export const PROJECT_COLORS = [
  "#2563eb",
  "#0891b2",
  "#059669",
  "#65a30d",
  "#d97706",
  "#ea580c",
  "#dc2626",
  "#db2777",
  "#9333ea",
  "#4f46e5",
  "#0284c7",
  "#475569",
];
