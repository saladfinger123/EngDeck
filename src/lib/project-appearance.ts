export const PROJECT_ICON_KEYS = [
  "briefcase",
  "file-diff",
  "wind",
  "flame",
  "factory",
  "wrench",
  "zap",
  "gauge",
  "hard-hat",
  "package",
  "truck",
  "building-2",
  "compass",
  "layers",
  "shield-check",
  "cpu",
  "globe",
  "folder-kanban",
  "milestone",
  "clipboard-check",
] as const;

export type ProjectIconKey = (typeof PROJECT_ICON_KEYS)[number];

const ICON_SET = new Set<string>(PROJECT_ICON_KEYS);

export function isProjectIconKey(value: unknown): value is ProjectIconKey {
  return typeof value === "string" && ICON_SET.has(value);
}

export function normalizeProjectIcon(value: string | null | undefined): ProjectIconKey | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  return isProjectIconKey(trimmed) ? trimmed : null;
}

export function normalizeProjectColor(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(trimmed) ? trimmed : null;
}

export function pickNextProjectColor(
  usedColors: Array<string | null | undefined>,
  palette: readonly string[],
): string {
  if (palette.length === 0) return "#2563eb";
  const used = new Set(
    usedColors
      .map((c) => normalizeProjectColor(c))
      .filter((c): c is string => Boolean(c)),
  );
  const unused = palette.find((c) => !used.has(c.toLowerCase()));
  return unused ?? palette[usedColors.length % palette.length];
}

export function projectMonogram(key: string, maxLen = 2): string {
  const cleaned = key.trim().toUpperCase();
  return cleaned ? cleaned.slice(0, maxLen) : "?";
}
