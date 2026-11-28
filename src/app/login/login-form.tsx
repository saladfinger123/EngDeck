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
  initialUsername,
  onFocusChange,
  onPendingChange,
}: {
  next?: string;
  initialUsername?: string;
  onFocusChange?: (focused: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalidFields, setInvalidFields] = useState({ username: false, password: false });
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialUsername) {
      passwordRef.current?.focus();
    }
  }, [initialUsername]);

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
    const missingUsername = !username;
    const missingPassword = !password;
    if (missingUsername || missingPassword) {
      setInvalidFields({ username: missingUsername, password: missingPassword });
      setError(
        missingUsername && missingPassword
          ? t("required")
          : missingUsername
            ? t("usernameRequired")
            : t("passwordRequired"),
      );
      if (missingUsername) usernameRef.current?.focus();
      else passwordRef.current?.focus();
      return;
    }
    setPending(true);
    setError(null);
    setInvalidFields({ username: false, password: false });
    try {
      await api("/auth/login", { body: { username, password } });
      router.replace(safeInternalPath(next));
      router.refresh();
    } catch (err) {
      setPending(false);
      if (err instanceof ApiClientError && err.status === 401) {
        setInvalidFields({ username: true, password: true });
        setError(t("invalid"));
      } else if (err instanceof ApiClientError && err.status === 403) {
        setError(t("deactivated"));
      } else if (err instanceof ApiClientError && err.code === "network") {
        setError(te("network"));
      } else {
        setError(te("generic"));
      }
    }
  }

  function syncCapsLock(e: React.KeyboardEvent<HTMLInputElement>) {
    setCapsLock(Boolean(e.getModifierState?.("CapsLock")));
  }

  const passwordToggleLabel = t(passwordVisible ? "hidePassword" : "showPassword");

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
          defaultValue={initialUsername || undefined}
          required
          autoComplete="username"
          placeholder={t("usernamePlaceholder")}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="none"
          enterKeyHint="next"
          disabled={pending}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !passwordRef.current?.value) {
              e.preventDefault();
              passwordRef.current?.focus();
            }
          }}
          onChange={() => {
            setError(null);
            setInvalidFields((prev) => (prev.username ? { ...prev, username: false } : prev));
          }}
          className="login-input h-11 rounded-xl px-3.5 text-base shadow-none transition-colors sm:text-sm"
          aria-invalid={invalidFields.username}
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
            onKeyDown={syncCapsLock}
            onKeyUp={syncCapsLock}
            onBlur={() => setCapsLock(false)}
            onChange={() => {
              setError(null);
              setInvalidFields((prev) => (prev.password ? { ...prev, password: false } : prev));
            }}
            className="login-input h-11 rounded-xl px-3.5 pr-11 text-base shadow-none transition-colors sm:text-sm"
            aria-invalid={invalidFields.password}
            aria-describedby={error ? "login-error" : undefined}
          />
          <button
            type="button"
            aria-label={passwordToggleLabel}
            title={passwordToggleLabel}
            onClick={() => setPasswordVisible((value) => !value)}
            disabled={pending}
            className="absolute inset-y-0 right-0 flex min-w-11 items-center justify-center rounded-r-xl text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
          >
            {passwordVisible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          </button>
        </div>
        {capsLock ? (
          <p className="text-xs text-muted-foreground" role="status">
            {t("capsLockOn")}
          </p>
        ) : null}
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
        className="login-cta group mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold"
        disabled={pending}
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
        <span>{pending ? t("signingIn") : t("signIn")}</span>
        {!pending && (
          <ArrowRight
            className="size-4 transition-transform duration-150 ease-out group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
            aria-hidden
          />
        )}
      </Button>
    </form>
  );
}
