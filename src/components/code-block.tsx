"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function CopyButton({ value, label, className, variant = "ghost" }: { value: string; label?: string; className?: string; variant?: "ghost" | "outline" | "default" }) {
  const t = useTranslations("common");
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const el = document.createElement("textarea");
      el.value = value;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      el.remove();
    }
    setCopied(true);
    toast.success(t("copied"));
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <Button type="button" variant={variant} size={label ? "sm" : "icon-sm"} onClick={copy} className={className} aria-label={label ?? t("copied")}>
      {copied ? <Check /> : <Copy />}
      {label}
    </Button>
  );
}

export function CodeBlock({ code, className }: { code: string; className?: string }) {
  return (
    <div className={cn("group relative rounded-lg border bg-muted/50", className)}>
      <pre className="overflow-x-auto p-3 pr-11 font-mono text-xs leading-relaxed whitespace-pre">{code}</pre>
      <CopyButton value={code} className="absolute top-1.5 right-1.5 opacity-70 group-hover:opacity-100" />
    </div>
  );
}
