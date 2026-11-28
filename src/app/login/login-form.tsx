"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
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

export function LoginForm({
  next,
  onFocusChange,
  onPendingChange,
}: {
  next?: string;
  onFocusChange?: (focused: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onPendingChange?.(pending);
  }, [pending, onPendingChange]);

  useEffect(() => {
    return () => {
      onPendingChange?.(false);
    };
  }, [onPendingChange]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const username = String(form.get("username") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (!username || !password) {
      setError(t("required"));
      if (!username) usernameRef.current?.focus();
      else passwordRef.current?.focus();
      return;
    }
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
    <form
      onSubmit={onSubmit}
      onFocusCapture={() => onFocusChange?.(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          onFocusChange?.(false);
        }
      }}
      className="space-y-4"
      noValidate
      aria-busy={pending}
    >
      <div className="space-y-2">
        <Label htmlFor="username" className="text-sm font-medium">{t("username")}</Label>
        <Input
          ref={usernameRef}
          id="username"
          name="username"
          required
          autoComplete="username"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="none"
          enterKeyHint="next"
          disabled={pending}
          className="h-11 rounded-xl border-input bg-background/60 dark:bg-secondary/60 px-3.5 text-base shadow-none transition-colors focus-visible:bg-card sm:text-sm"
          aria-invalid={!!error}
          aria-describedby={error ? "login-error" : undefined}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password" className="text-sm font-medium">{t("password")}</Label>
        <div className="relative">
          <Input
            ref={passwordRef}
            id="password"
            name="password"
            type={passwordVisible ? "text" : "password"}
            required
            autoComplete="current-password"
            enterKeyHint="done"
            disabled={pending}
            className="h-11 rounded-xl border-input bg-background/60 dark:bg-secondary/60 px-3.5 pr-11 text-base shadow-none transition-colors focus-visible:bg-card sm:text-sm"
            aria-invalid={!!error}
            aria-describedby={error ? "login-error" : undefined}
          />
          <button
            type="button"
            aria-label={t(passwordVisible ? "hidePassword" : "showPassword")}
            aria-pressed={passwordVisible}
            onClick={() => setPasswordVisible((value) => !value)}
            disabled={pending}
            className="absolute inset-y-0 right-1 flex min-w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
          >
            {passwordVisible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          </button>
        </div>
      </div>
      <div
        id="login-error"
        role="alert"
        className={
          error
            ? "flex items-start gap-2.5 rounded-xl border border-destructive/25 bg-destructive/8 px-3.5 py-2.5 text-sm leading-6 text-destructive"
            : "sr-only"
        }
      >
        {error ? (
          <>
            <AlertCircle className="mt-1 size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </>
        ) : null}
      </div>
      <Button
        type="submit"
        className="group mt-1 h-11 w-full rounded-xl text-sm font-semibold shadow-[0_10px_24px_-14px_rgba(29,78,216,0.55)] dark:shadow-[0_12px_28px_-14px_rgba(0,0,0,0.75)]"
        disabled={pending}
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
        <span>{pending ? t("signingIn") : t("signIn")}</span>
        {!pending && (
          <ArrowRight
            className="ml-auto size-4 transition-transform duration-150 ease-out group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
            aria-hidden
          />
        )}
      </Button>
    </form>
  );
}
