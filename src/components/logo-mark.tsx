"use client";

/* Brand mark assets are tiny local PNGs; next/image adds no value here. */
/* eslint-disable @next/next/no-img-element */

import { cn } from "@/lib/utils";

type Variant = "auto" | "light" | "dark";

/**
 * Official Vertex mark — folded-ribbon V (violet→cyan).
 * `auto` follows the app theme class on <html> (next-themes), not OS preference alone.
 * Pass `dark` / `light` to force a variant (e.g. login hero on a dark panel).
 */
export function LogoMark({ className, variant = "auto" }: { className?: string; variant?: Variant }) {
  const imgClass = "size-full";
  if (variant === "dark") {
    return (
      <span className={cn("relative inline-block size-7 shrink-0", className)} aria-hidden>
        <img src="/vertex-icon-dark.png" alt="" width={28} height={28} className={imgClass} draggable={false} />
      </span>
    );
  }
  if (variant === "light") {
    return (
      <span className={cn("relative inline-block size-7 shrink-0", className)} aria-hidden>
        <img src="/vertex-icon-light.png" alt="" width={28} height={28} className={imgClass} draggable={false} />
      </span>
    );
  }
  return (
    <span className={cn("relative inline-block size-7 shrink-0", className)} aria-hidden>
      <img
        src="/vertex-icon-dark.png"
        alt=""
        width={28}
        height={28}
        className={cn(imgClass, "hidden dark:block")}
        draggable={false}
      />
      <img
        src="/vertex-icon-light.png"
        alt=""
        width={28}
        height={28}
        className={cn(imgClass, "block dark:hidden")}
        draggable={false}
      />
    </span>
  );
}
