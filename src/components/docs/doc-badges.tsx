"use client";

import { useLocale, useTranslations } from "next-intl";
import { useOptionalAppData } from "@/components/app-data";
import { resolveDisciplineLabel } from "@/lib/doc-engineering";
import { Bot, Lock, PlusCircle, Sparkles } from "lucide-react";
import type { DocAiPolicy, DocDiscipline, DocStatus, DocType } from "@/lib/doc-engineering";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<DocStatus, string> = {
  draft: "border-muted-foreground/30 bg-muted text-muted-foreground",
  review: "border-warning/35 bg-warning/10 text-warning",
  effective: "border-success/35 bg-success/10 text-success",
  superseded: "border-destructive/30 bg-destructive/10 text-destructive line-through",
};

const POLICY_STYLE: Record<DocAiPolicy, string> = {
  read_only: "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  append_only: "border-agent/35 bg-agent/10 text-agent",
  editable: "border-border bg-muted/60 text-muted-foreground",
};

export function DocNoBadge({ docNo, className }: { docNo: string | null | undefined; className?: string }) {
  if (!docNo) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground/85", className)}>
      {docNo}
    </span>
  );
}

export function DocTypeBadge({ docType, className }: { docType: DocType | null | undefined; className?: string }) {
  const t = useTranslations("docs.engineering.docType");
  if (!docType) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded border border-primary/20 bg-primary/8 px-1.5 py-0.5 text-[11px] font-medium text-primary", className)}>
      {t(docType)}
    </span>
  );
}

export function DocDisciplineBadge({ discipline, className }: { discipline: DocDiscipline | null | undefined; className?: string }) {
  const locale = useLocale();
  const appData = useOptionalAppData();
  if (!discipline) return null;
  const label = resolveDisciplineLabel(discipline, appData?.meta.disciplines ?? [], locale);
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded border bg-secondary px-1.5 py-0.5 text-[11px] text-secondary-foreground", className)}>
      {label}
    </span>
  );
}

export function DocStatusBadge({ status, className }: { status: DocStatus | null | undefined; className?: string }) {
  const t = useTranslations("docs.engineering.docStatus");
  if (!status) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[11px] font-medium", STATUS_STYLE[status], className)}>
      {t(status)}
    </span>
  );
}

export function DocRevisionBadge({ revision, className }: { revision: string | null | undefined; className?: string }) {
  if (!revision) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground", className)}>
      {revision}
    </span>
  );
}

export function DocAiPinnedBadge({ pinned, className }: { pinned: boolean | null | undefined; className?: string }) {
  const t = useTranslations("docs.engineering");
  if (!pinned) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded border border-agent/35 bg-agent/10 px-1.5 py-0.5 text-[11px] font-medium text-agent", className)}>
      <Sparkles className="size-3" />
      {t("aiPinnedShort")}
    </span>
  );
}

export function DocAiPolicyBadge({ policy, className }: { policy: DocAiPolicy | null | undefined; className?: string }) {
  const t = useTranslations("docs.engineering.aiPolicy");
  if (!policy) return null;
  const Icon = policy === "read_only" ? Lock : policy === "append_only" ? PlusCircle : Bot;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium", POLICY_STYLE[policy], className)}>
      <Icon className="size-3" />
      {t(policy)}
    </span>
  );
}
