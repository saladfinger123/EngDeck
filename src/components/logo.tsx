import { getTranslations } from "next-intl/server";
import { cn } from "@/lib/utils";
import { LogoMark } from "./logo-mark";

export async function Logo({ className }: { className?: string }) {
  const t = await getTranslations("common");
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-heading font-semibold tracking-[-0.02em]", className)}>
      <LogoMark />
      <span>{t("appName")}</span>
    </span>
  );
}
