import { cn } from "@/lib/utils";

/** EngDeck Stacked Deck Mark — three horizontal project bars with an Agent signal node. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex size-7 shrink-0 items-center justify-center", className)} aria-hidden>
      <svg viewBox="0 0 28 28" fill="none" className="size-full" aria-hidden="true">
        <rect
          x="1"
          y="1"
          width="26"
          height="26"
          rx="6"
          fill="color-mix(in srgb, var(--primary) 8%, var(--card))"
          stroke="color-mix(in srgb, var(--primary) 20%, var(--border))"
          strokeWidth="1.2"
        />
        <rect x="6.5" y="7.5" width="15" height="2.6" rx="1.3" fill="var(--primary)" />
        <rect x="6.5" y="12.7" width="9.5" height="2.6" rx="1.3" fill="var(--primary)" />
        <circle cx="19.8" cy="14" r="1.8" fill="var(--agent)" />
        <rect x="6.5" y="17.9" width="15" height="2.6" rx="1.3" fill="var(--primary)" />
      </svg>
    </span>
  );
}
