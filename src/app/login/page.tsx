import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { History, ListTodo, Server } from "lucide-react";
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
  const [t, tc] = await Promise.all([getTranslations("auth"), getTranslations("common")]);
  const { next } = await searchParams;
  const features = [
    { icon: ListTodo, text: t("feature1") },
    { icon: History, text: t("feature2") },
    { icon: Server, text: t("feature3") },
  ];

  return (
    <div className="login-scene min-h-svh text-foreground">
      <div className="grid min-h-svh w-full lg:grid-cols-[minmax(0,1.08fr)_minmax(440px,0.92fr)]">
        <aside className="relative hidden min-h-svh flex-col px-10 py-9 lg:flex xl:px-16 xl:py-12">
          <header className="relative z-10"><Logo className="text-lg" /></header>
          <div className="relative z-10 flex flex-1 flex-col justify-center py-12">
            <h2 className="max-w-[17ch] font-heading text-[clamp(2.5rem,3.6vw,3.75rem)] leading-[1.12] font-semibold tracking-[-0.035em] text-balance">{t("heroTitle")}</h2>
            <p className="mt-5 max-w-[44ch] text-base leading-7 text-muted-foreground">{t("heroBody")}</p>
          </div>
          <div className="relative z-10 border-t border-border/70 pt-5">
            <ul className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
              {features.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-2 text-sm text-muted-foreground whitespace-nowrap">
                  <Icon className="size-4 shrink-0 text-primary" aria-hidden />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-xs text-muted-foreground">&copy; {tc("appName")}</p>
          </div>
        </aside>
        <main className="relative flex min-h-svh flex-col bg-card lg:border-s lg:border-border">
          <header className="relative z-10 flex items-center justify-between px-5 py-5 sm:px-9 sm:py-7 lg:justify-end lg:px-12">
            <Logo className="text-lg lg:hidden" />
            <div className="flex items-center gap-1"><LocaleSwitcher /><ThemeToggle /></div>
          </header>
          <div className="relative z-10 flex flex-1 items-center justify-center px-6 py-12 sm:px-9 lg:px-12">
            <div className="vx-enter w-full max-w-[400px]">
              <h1 className="font-heading text-[clamp(1.75rem,2.6vw,2.25rem)] leading-tight font-semibold tracking-[-0.03em] text-balance">{t("title")}</h1>
              <div className="mt-7"><LoginForm next={typeof next === "string" ? next : undefined} /></div>
              <p className="mt-6 border-t border-border/70 pt-4 text-xs text-muted-foreground">{t("accessNote")}</p>
            </div>
          </div>
          <footer className="relative z-10 px-6 pb-6 text-xs text-muted-foreground sm:px-9 lg:px-12 lg:pb-8">
            <span className="lg:hidden">&copy; {tc("appName")}</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
