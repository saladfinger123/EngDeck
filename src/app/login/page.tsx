import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getActor } from "@/server/auth";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { Logo } from "@/components/logo";
import { sanitizePrefillUsername } from "@/lib/user-invite";
import { LoginStage } from "./login-stage";

export async function generateMetadata() {
  const t = await getTranslations("auth");
  return { title: t("signIn") };
}

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getActor()) redirect("/");
  const [t, tc] = await Promise.all([getTranslations("auth"), getTranslations("common")]);
  const { next, username } = await searchParams;
  const initialUsername = sanitizePrefillUsername(username);
  const features = [
    { id: "handoffs" as const, text: t("feature1") },
    { id: "docs" as const, text: t("feature2") },
    { id: "mcp" as const, text: t("feature3") },
  ];

  return (
    <LoginStage
      logo={<Logo className="text-base sm:text-lg" />}
      topControls={
        <>
          <LocaleSwitcher compactLabel />
          <ThemeToggle className="size-11 rounded-xl" />
        </>
      }
      next={typeof next === "string" ? next : undefined}
      initialUsername={initialUsername || undefined}
      heroTitle={t("heroTitle")}
      heroBody={t("heroBody")}
      cardTitle={t("title")}
      accessNote={t("accessNote")}
      pauseMotionLabel={t("pauseMotion")}
      playMotionLabel={t("playMotion")}
      skipToSignInLabel={t("skipToSignIn")}
      copyright={tc("appName")}
      features={features}
    />
  );
}
