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
  const t = await getTranslations("auth");
  const { next } = await searchParams;
  const features = [
    { icon: ListTodo, text: t("feature1") },
    { icon: History, text: t("feature2") },
    { icon: Server, text: t("feature3") },
  ];

  return (
    <div className="login-scene min-h-svh text-foreground">
      <div aria-hidden className="login-scene-accent" />
      <div className="grid min-h-svh w-full lg:grid-cols-[minmax(0,1.08fr)_minmax(440px,0.92fr)]">
        <aside className="relative hidden min-h-svh flex-col px-10 py-9 lg:flex xl:px-16 xl:py-12">
          <header className="relative z-10"><Logo className="text-lg" /></header>
          <div className="relative z-10 flex flex-1 flex-col justify-center py-20">
            <h2 className="max-w-[17ch] font-heading text-[clamp(2.75rem,3.8vw,4.25rem)] leading-[1.13] font-semibold tracking-[-0.035em] text-balance">{t("heroTitle")}</h2>
            <p className="mt-7 max-w-[54ch] text-base leading-8 text-muted-foreground">{t("heroBody")}</p>
          </div>
          <div className="relative z-10 border-t border-border/70 pt-5">
            <ul className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between xl:gap-5">
              {features.map(({ icon: Icon, text }) => (
                <li key={text} className="flex min-w-0 items-start gap-3 text-sm leading-6 text-muted-foreground">
                  <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
            <p className="mt-10 text-xs text-muted-foreground">&copy; Vertex</p>
          </div>
        </aside>
        <main className="relative flex min-h-svh flex-col">
          <header className="relative z-10 flex items-center justify-between px-5 py-5 sm:px-9 sm:py-7 lg:justify-end lg:px-12">
            <Logo className="text-lg lg:hidden" />
            <div className="flex items-center gap-1"><LocaleSwitcher /><ThemeToggle /></div>
          </header>
          <div className="relative z-10 flex flex-1 items-center justify-center px-6 py-12 sm:px-9 lg:px-12">
            <div className="vx-enter w-full max-w-[420px]">
              <div className="space-y-3">
                <h1 className="font-heading text-[clamp(2rem,3vw,2.75rem)] leading-tight font-semibold tracking-[-0.035em] text-balance">{t("title")}</h1>
                <p className="max-w-[42ch] text-sm leading-7 text-muted-foreground">{t("subtitle")}</p>
              </div>
              <div className="mt-9"><LoginForm next={typeof next === "string" ? next : undefined} /></div>
              <p className="mt-8 border-t border-border/70 pt-6 text-xs leading-6 text-muted-foreground">{t("accessNote")}</p>
            </div>
          </div>
          <footer className="relative z-10 px-6 pb-6 text-xs text-muted-foreground sm:px-9 lg:px-12 lg:pb-8">
            <span className="lg:hidden">&copy; Vertex</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
