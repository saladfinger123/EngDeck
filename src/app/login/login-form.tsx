"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiClientError } from "@/lib/api-client";

function safeInternalPath(next?: string) {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\") || next.includes("@")) return "/";
  try {
    const u = new URL(next, "http://local.invalid");
    if (u.host !== "local.invalid") return "/";
    return `${u.pathname}${u.search}${u.hash}` || "/";
  } catch {
    return "/";
  }
}

export function LoginForm({ next }: { next?: string }) {
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const username = String(form.get("username") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (!username || !password) return setError(t("required"));
    setPending(true);
    setError(null);
    try {
      await api("/auth/login", { body: { username, password } });
      router.replace(safeInternalPath(next));
      router.refresh();
    } catch (err) {
      setPending(false);
      if (err instanceof ApiClientError && err.status === 401) setError(t("invalid"));
      else if (err instanceof ApiClientError && err.status === 403) setError(t("deactivated"));
      else if (err instanceof ApiClientError && err.code === "network") setError(te("network"));
      else setError(te("generic"));
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="space-y-2">
        <Label htmlFor="username">{t("username")}</Label>
        <Input id="username" name="username" autoComplete="username" autoFocus className="h-10" aria-invalid={!!error} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">{t("password")}</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          className="h-10"
          aria-invalid={!!error}
        />
      </div>
      {error && (
        <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          {error}
        </p>
      )}
      <Button type="submit" className="h-10 w-full" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}
        {pending ? t("signingIn") : t("signIn")}
      </Button>
    </form>
  );
}
