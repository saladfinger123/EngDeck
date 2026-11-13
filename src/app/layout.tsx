import type { Metadata } from "next";
import { Sora, Source_Code_Pro } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { MotionRoot } from "@/components/motion/motion-root";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const sora = Sora({
  variable: "--font-sora",
  subsets: ["latin"],
  display: "swap",
});

const sourceCode = Source_Code_Pro({
  variable: "--font-source-code",
  subsets: ["latin"],
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return {
    title: { default: t("appName"), template: `%s · ${t("appName")}` },
    description: "Self-hosted project management and knowledge base.",
    icons: {
      icon: [
        { url: "/vertex-favicon-v2.ico", sizes: "any" },
        { url: "/icon-32.png", sizes: "32x32", type: "image/png" },
      ],
      apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    },
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  return (
    <html lang={locale} suppressHydrationWarning className={`${sora.variable} ${sourceCode.variable} h-full antialiased`}>
      <body className="min-h-full">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          <MotionRoot>
            <NextIntlClientProvider>
              <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
              <Toaster position="bottom-right" richColors closeButton />
            </NextIntlClientProvider>
          </MotionRoot>
        </ThemeProvider>
      </body>
    </html>
  );
}
