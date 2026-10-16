import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CheckCircle2 } from "lucide-react";
import { getActor } from "@/server/auth";
import { LoginForm } from "./login-form";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { Logo } from "@/components/logo";

export async function generateMetadata() {
  const t = await getTranslations("auth");
  return { title: t("signIn") };
}

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getActor()) redirect("/");
  const t = await getTranslations("auth");
  const { next } = await searchParams;
  return (
    <div className="grid min-h-svh lg:grid-cols-[1.05fr_1fr]">
      <aside className="vx-atmosphere relative hidden overflow-hidden bg-[oklch(0.2_0.04_255)] text-white lg:flex lg:flex-col lg:justify-between lg:p-12 dark:bg-[oklch(0.14_0.03_255)]">
        <div className="vx-atmosphere-layer" aria-hidden />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-16 size-[28rem] rounded-full opacity-70 blur-3xl"
          style={{ background: "var(--ribbon)" }}
        />
        <Logo className="relative z-10 text-white" markVariant="dark" />
        <div className="relative z-10 max-w-md space-y-6">
          <h2 className="font-heading text-3xl leading-tight font-semibold tracking-[-0.03em]">{t("heroTitle")}</h2>
          <p className="text-base text-white/70">{t("heroBody")}</p>
          <ul className="space-y-3 text-sm text-white/85">
            {(["feature1", "feature2", "feature3"] as const).map((k) => (
              <li key={k} className="flex items-center gap-2.5">
                <span className="flex size-6 items-center justify-center rounded-md border border-white/15 bg-white/5">
                  <CheckCircle2 className="size-3.5 text-[oklch(0.82_0.1_205)]" />
                </span>
                {t(k)}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative z-10 text-xs text-white/40">© Vertex</p>
      </aside>
      <main className="vx-atmosphere relative flex flex-col">
        <div className="vx-atmosphere-layer opacity-60" aria-hidden />
        <div className="relative z-10 flex items-center justify-between p-4 sm:p-6">
          <Logo className="lg:invisible" />
          <div className="flex items-center gap-1">
            <LocaleSwitcher />
            <ThemeToggle />
          </div>
        </div>
        <div className="relative z-10 flex flex-1 items-center justify-center px-4 pb-16 sm:px-6">
          <div className="vx-enter w-full max-w-sm space-y-8">
            <div className="space-y-2">
              <h1 className="font-heading text-2xl font-semibold tracking-[-0.03em]">{t("title")}</h1>
              <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
            </div>
            <LoginForm next={typeof next === "string" ? next : undefined} />
            <p className="rounded-lg border border-dashed bg-muted/30 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
              {t("defaultHint", { username: "admin", password: "admin123" })}
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
