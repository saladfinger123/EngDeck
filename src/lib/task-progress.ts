export function normalizeLatestProgressSummary(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function buildLatestProgressPatch(value: string | null | undefined, now = new Date()): {
  latestProgressSummary: string | null;
  latestProgressAt: Date | null;
} {
  const summary = normalizeLatestProgressSummary(value);
  return {
    latestProgressSummary: summary,
    latestProgressAt: summary ? now : null,
  };
}
