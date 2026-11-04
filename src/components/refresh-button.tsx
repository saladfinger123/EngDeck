"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Re-fetch the current server-rendered panel without a full navigation. */
export function RefreshButton() {
  const t = useTranslations("common");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-8 gap-1.5"
      onClick={() => startTransition(() => router.refresh())}
      disabled={pending}
      aria-label={t("refresh")}
      title={t("refresh")}
    >
      <RefreshCw className={cn(pending && "animate-spin")} />
      <span className="hidden sm:inline">{pending ? t("refreshing") : t("refresh")}</span>
    </Button>
  );
}
