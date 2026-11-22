"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function fallbackCopy(value: string) {
  const el = document.createElement("textarea");
  el.value = value;
  el.readOnly = true;
  el.style.position = "fixed";
  el.style.insetBlockStart = "0";
  el.style.opacity = "0";
  document.body.appendChild(el);
  el.select();
  try {
    const ok = document.execCommand("copy");
    if (!ok) throw new Error("Copy failed");
  } finally {
    el.remove();
  }
}

export function CopyButton({
  value,
  label,
  className,
  variant = "ghost",
  showToast = true,
  onCopy,
}: {
  value: string;
  label?: string;
  className?: string;
  variant?: "ghost" | "outline" | "default";
  showToast?: boolean;
  onCopy?: (ok: boolean) => void;
}) {
  const t = useTranslations("common");
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  async function copy() {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    try {
      try {
        await navigator.clipboard.writeText(value);
      } catch {
        fallbackCopy(value);
      }
      setCopied(true);
      if (showToast) toast.success(t("copied"));
      onCopy?.(true);
      timerRef.current = setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1500);
    } catch {
      setCopied(false);
      if (showToast) toast.error(t("copyFailed"));
      onCopy?.(false);
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={label ? "sm" : "icon-sm"}
      onClick={copy}
      data-copied={copied ? "" : undefined}
      className={className}
      aria-label={label ?? t("copy")}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {label}
    </Button>
  );
}

export function CodeBlock({ code, className }: { code: string; className?: string }) {
  return (
    <div className={cn("group relative rounded-lg border bg-muted/50", className)}>
      <pre
        tabIndex={0}
        className="overflow-x-auto rounded-lg p-3 pr-11 font-mono text-xs leading-relaxed whitespace-pre focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {code}
      </pre>
      <CopyButton
        value={code}
        className="absolute top-1.5 right-1.5 opacity-70 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 focus-visible:opacity-100 data-copied:opacity-100 [@media(hover:none)]:opacity-100"
      />
    </div>
  );
}
