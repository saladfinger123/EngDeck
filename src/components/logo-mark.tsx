import Image from "next/image";
import { cn } from "@/lib/utils";

/** The same source-derived Vertex icon is used in every theme. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-block size-7 shrink-0", className)} aria-hidden>
      <Image
        src="/icon-192.png"
        alt=""
        width={28}
        height={28}
        loading="eager"
        className="size-full"
        draggable={false}
      />
    </span>
  );
}
