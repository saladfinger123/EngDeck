export const SELECT_COL_WIDTH = 44;

export const minColumnWidth = (id: string) => (id === "title" ? 240 : id === "key" ? 90 : 96);
export const maxColumnWidth = (id: string) => (id === "title" ? 2400 : 560);
export const defaultColumnWidth = (id: string) => (id === "title" ? 380 : id === "key" ? 104 : 140);

export const clampColumnWidth = (id: string, value: number) =>
  Math.max(minColumnWidth(id), Math.min(maxColumnWidth(id), Math.round(value)));

export function computeMaximizeTitleWidths({
  visibleIds,
  containerWidth,
  measuredWidths,
}: {
  visibleIds: string[];
  containerWidth: number;
  measuredWidths: Record<string, number>;
}): Record<string, number> {
  const next: Record<string, number> = {};
  let otherTotal = SELECT_COL_WIDTH;

  for (const id of visibleIds) {
    if (id === "title") continue;
    const raw = measuredWidths[id];
    const width = clampColumnWidth(
      id,
      typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : defaultColumnWidth(id),
    );
    next[id] = width;
    otherTotal += width;
  }

  if (visibleIds.includes("title")) {
    const availableWidth =
      Number.isFinite(containerWidth) && containerWidth > 0
        ? Math.floor(containerWidth) - otherTotal
        : defaultColumnWidth("title");
    next.title = clampColumnWidth("title", availableWidth);
  }

  return next;
}
