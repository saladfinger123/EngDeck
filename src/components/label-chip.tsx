import { cn } from "@/lib/utils";

export type LabelLike = { id: number; name: string; color: string };

export function LabelChip({ label, className, onRemove }: { label: LabelLike; className?: string; onRemove?: () => void }) {
  return (
    <span
      className={cn("inline-flex h-5 max-w-full items-center gap-1 rounded-full border px-2 text-[11px] font-medium", className)}
      style={{ borderColor: `${label.color}55`, backgroundColor: `${label.color}1a`, color: `color-mix(in oklch, ${label.color} 75%, var(--foreground))` }}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: label.color }} />
      <span className="truncate">{label.name}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} className="-mr-1 ml-0.5 rounded-full px-0.5 opacity-60 hover:opacity-100" aria-label="×">
          ×
        </button>
      )}
    </span>
  );
}

export function LabelList({ labels, max = 3, className }: { labels: LabelLike[]; max?: number; className?: string }) {
  if (!labels.length) return null;
  const shown = labels.slice(0, max);
  return (
    <span className={cn("flex min-w-0 flex-wrap items-center gap-1", className)}>
      {shown.map((l) => (
        <LabelChip key={l.id} label={l} />
      ))}
      {labels.length > max && <span className="text-[11px] text-muted-foreground">+{labels.length - max}</span>}
    </span>
  );
}
