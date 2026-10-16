"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const t = useTranslations("errors");
  const tc = useTranslations("common");
  useEffect(() => console.error(error), [error]);
  return (
    <div className="vx-enter flex min-h-[60vh] flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="flex size-12 items-center justify-center rounded-xl border border-destructive/25 bg-destructive/10">
        <AlertTriangle className="size-5 text-destructive" />
      </div>
      <div className="space-y-1.5">
        <h2 className="font-heading text-lg font-semibold tracking-tight">{t("pageTitle")}</h2>
        <p className="max-w-md text-sm text-muted-foreground">{t("pageBody")}</p>
        {error.digest && <p className="font-mono text-xs text-muted-foreground/60">{error.digest}</p>}
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => retry()}>
          <RotateCcw />
          {tc("retry")}
        </Button>
        <Button asChild>
          <Link href="/">{t("goHome")}</Link>
        </Button>
      </div>
    </div>
  );
}
