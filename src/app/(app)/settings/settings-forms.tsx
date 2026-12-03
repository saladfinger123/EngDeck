"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Loader2, Monitor, Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { LOCALE_NAMES, persistLocale } from "@/components/locale-switcher";
import { UserAvatar } from "@/components/user-avatar";
import type { NotificationType } from "@/server/services/notifications";
import type { UserDTO } from "@/server/services/users";
import type { Locale } from "@/i18n/config";
import { ApiClientError, api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";

const NOTIFICATION_TYPES: readonly NotificationType[] = [
  "task_assigned",
  "task_review",
  "task_commented",
  "comment_mentioned",
  "comment_replied",
  "task_follow_up",
  "handoff_received",
  "handoff_accepted",
  "handoff_rejected",
  "doc_updated",
] as const;

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-4 rounded-xl border bg-card p-5 md:grid-cols-[13rem_1fr] md:gap-8">
      <div>
        <h2 className="font-medium">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
  ariaLabelledBy,
}: {
  value: T;
  options: { value: T; label: string; icon?: typeof Sun }[];
  onChange: (v: T) => void;
  disabled?: boolean;
  ariaLabelledBy?: string;
}) {
  return (
    <div role="group" aria-labelledby={ariaLabelledBy} className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={disabled}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors disabled:opacity-60",
            value === o.value ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.icon && <o.icon className="size-4" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SettingsForms({ user }: { user: UserDTO }) {
  const t = useTranslations("settings");
  const tt = useTranslations("topbar");
  const tu = useTranslations("users");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const router = useRouter();
  const locale = useLocale();
  const { theme, setTheme } = useTheme();
  const apiError = useApiError();
  const [localePending, startLocale] = useTransition();
  const displayNameRef = useRef<HTMLInputElement>(null);
  const pwCurrentRef = useRef<HTMLInputElement>(null);
  const pwNewRef = useRef<HTMLInputElement>(null);
  const pwConfirmRef = useRef<HTMLInputElement>(null);
  const [profile, setProfile] = useState({
    displayName: user.displayName,
    email: user.email ?? "",
    title: user.title ?? "",
    phone: user.phone ?? "",
  });
  const [profileNameTouched, setProfileNameTouched] = useState(false);
  const [profileSubmitted, setProfileSubmitted] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [pwTouched, setPwTouched] = useState<{ currentPassword?: boolean; newPassword?: boolean; confirm?: boolean }>({});
  const [pwSubmitted, setPwSubmitted] = useState(false);
  const [pwServerError, setPwServerError] = useState<string | null>(null);
  const [savingPw, setSavingPw] = useState(false);
  const [disabledTypes, setDisabledTypes] = useState<Set<string>>(() => new Set(user.notificationPrefs?.disabledTypes ?? []));
  const [savingNotif, setSavingNotif] = useState(false);

  const showNameErr = (profileNameTouched || profileSubmitted) && !profile.displayName.trim();
  const pwErrors = {
    currentPassword: !pw.currentPassword ? te("validation") : pwServerError,
    newPassword: pw.newPassword.length < 6 ? t("securityBody") : null,
    confirm: pw.newPassword !== pw.confirm ? t("mismatch") : null,
  };
  const showCurrentErr = Boolean((pwTouched.currentPassword || pwSubmitted || pwServerError) && pwErrors.currentPassword);
  const showNewErr = Boolean((pwTouched.newPassword || pwSubmitted) && pwErrors.newPassword);
  const showConfirmErr = Boolean((pwTouched.confirm || pwSubmitted) && pwErrors.confirm);

  return (
    <div className="space-y-6">
      <Section title={t("profile")} description={t("profileBody")}>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setProfileSubmitted(true);
            if (!profile.displayName.trim()) {
              displayNameRef.current?.focus();
              return;
            }
            setSavingProfile(true);
            try {
              await api("/me", {
                method: "PATCH",
                body: {
                  displayName: profile.displayName.trim(),
                  email: profile.email.trim() || null,
                  title: profile.title.trim() || null,
                  phone: profile.phone.trim() || null,
                },
              });
              toast.success(tc("saved"));
              setProfileNameTouched(false);
              setProfileSubmitted(false);
              router.refresh();
            } catch (err) {
              apiError.show(err);
            } finally {
              setSavingProfile(false);
            }
          }}
        >
          <div className="flex items-center gap-3 sm:col-span-2">
            <UserAvatar user={{ displayName: profile.displayName || user.displayName, avatarColor: user.avatarColor }} size="lg" />
            <div className="text-sm">
              <p className="font-medium">@{user.username}</p>
              <p className="text-muted-foreground">
                {tu(`roles.${user.role}`)}
                {user.departmentName && ` · ${user.departmentName}`}
              </p>
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="s-name">{tu("form.displayName")}</Label>
            <Input
              ref={displayNameRef}
              id="s-name"
              autoComplete="name"
              value={profile.displayName}
              aria-invalid={showNameErr ? true : false}
              aria-describedby={showNameErr ? "s-name-error" : undefined}
              onBlur={() => setProfileNameTouched(true)}
              onChange={(e) => setProfile({ ...profile, displayName: e.target.value })}
            />
            {showNameErr && <p id="s-name-error" className="text-xs text-destructive">{te("validation")}</p>}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="s-title">{tu("form.title")}</Label>
            <Input id="s-title" autoComplete="organization-title" value={profile.title} onChange={(e) => setProfile({ ...profile, title: e.target.value })} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="s-email">{tu("form.email")}</Label>
            <Input
              id="s-email"
              type="email"
              autoComplete="email"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              value={profile.email}
              onChange={(e) => setProfile({ ...profile, email: e.target.value })}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="s-phone">{tu("form.phone")}</Label>
            <Input id="s-phone" type="tel" autoComplete="tel" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />
          </div>
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" disabled={savingProfile}>
              {savingProfile && <Loader2 className="animate-spin" />}
              {tc("save")}
            </Button>
          </div>
        </form>
      </Section>

      <Section title={t("preferences")} description={t("preferencesBody")}>
        <div className="space-y-5">
          <div className="space-y-2">
            <span id="s-lang-label" data-slot="label" className="flex items-center gap-2 text-sm leading-none font-medium select-none">
              {t("language")}
            </span>
            <div className="flex items-center gap-2">
              <Segmented
                ariaLabelledBy="s-lang-label"
                value={locale as Locale}
                disabled={localePending}
                options={(Object.keys(LOCALE_NAMES) as Locale[]).map((l) => ({ value: l, label: LOCALE_NAMES[l] }))}
                onChange={(l) =>
                  startLocale(async () => {
                    await persistLocale(l, true);
                    router.refresh();
                  })
                }
              />
              {localePending && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
            </div>
          </div>
          <div className="space-y-2">
            <span id="s-theme-label" data-slot="label" className="flex items-center gap-2 text-sm leading-none font-medium select-none">
              {t("theme")}
            </span>
            <Segmented
              ariaLabelledBy="s-theme-label"
              value={(theme ?? "system") as "light" | "dark" | "system"}
              options={[
                { value: "light", label: tt("light"), icon: Sun },
                { value: "dark", label: tt("dark"), icon: Moon },
                { value: "system", label: tt("system"), icon: Monitor },
              ]}
              onChange={(v) => {
                setTheme(v);
                void api("/me", { method: "PATCH", body: { theme: v } }).catch(() => undefined);
              }}
            />
          </div>
        </div>
      </Section>

      <Section title={t("notifications.title")} description={t("notifications.body")}>
        <div className="space-y-4">
          <div className="divide-y rounded-lg border">
            {NOTIFICATION_TYPES.map((type) => {
              const enabled = !disabledTypes.has(type);
              const switchId = `notif-${type}`;
              return (
                <div key={type} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <Label htmlFor={switchId} className="cursor-pointer text-sm font-normal">
                    {t(`notifications.types.${type}` as never)}
                  </Label>
                  <Switch
                    id={switchId}
                    checked={enabled}
                    onCheckedChange={(on) => {
                      setDisabledTypes((prev) => {
                        const next = new Set(prev);
                        if (on) next.delete(type);
                        else next.add(type);
                        return next;
                      });
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{t("notifications.hint")}</span>
            <Button
              type="button"
              disabled={savingNotif}
              onClick={async () => {
                setSavingNotif(true);
                try {
                  await api("/me", {
                    method: "PATCH",
                    body: { notificationPrefs: { disabledTypes: [...disabledTypes] } },
                  });
                  toast.success(tc("saved"));
                  router.refresh();
                } catch (err) {
                  apiError.show(err);
                } finally {
                  setSavingNotif(false);
                }
              }}
            >
              {savingNotif && <Loader2 className="animate-spin" />}
              {tc("save")}
            </Button>
          </div>
        </div>
      </Section>

      <Section title={t("security")} description={t("securityBody")}>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setPwSubmitted(true);
            if (!pw.currentPassword) {
              pwCurrentRef.current?.focus();
              return;
            }
            if (pw.newPassword.length < 6) {
              pwNewRef.current?.focus();
              return;
            }
            if (pw.newPassword !== pw.confirm) {
              pwConfirmRef.current?.focus();
              return;
            }
            setSavingPw(true);
            try {
              await api("/me/password", { body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } });
              toast.success(t("passwordChanged"));
              setPw({ currentPassword: "", newPassword: "", confirm: "" });
              setPwTouched({});
              setPwSubmitted(false);
              setPwServerError(null);
            } catch (err) {
              if (err instanceof ApiClientError && err.status === 400) {
                setPwServerError(te("validation"));
                pwCurrentRef.current?.focus();
              }
              apiError.show(err);
            } finally {
              setSavingPw(false);
            }
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="pw-current">{t("currentPassword")}</Label>
            <Input
              ref={pwCurrentRef}
              id="pw-current"
              type="password"
              autoComplete="current-password"
              value={pw.currentPassword}
              aria-invalid={showCurrentErr ? true : false}
              aria-describedby={showCurrentErr ? "pw-current-error" : undefined}
              onBlur={() => setPwTouched((x) => ({ ...x, currentPassword: true }))}
              onChange={(e) => {
                setPw({ ...pw, currentPassword: e.target.value });
                setPwServerError(null);
              }}
            />
            {showCurrentErr && <p id="pw-current-error" className="text-xs text-destructive">{pwErrors.currentPassword}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="pw-new">{t("newPassword")}</Label>
              <Input
                ref={pwNewRef}
                id="pw-new"
                type="password"
                autoComplete="new-password"
                value={pw.newPassword}
                aria-invalid={showNewErr ? true : false}
                aria-describedby={showNewErr ? "pw-new-error" : undefined}
                onBlur={() => setPwTouched((x) => ({ ...x, newPassword: true }))}
                onChange={(e) => setPw({ ...pw, newPassword: e.target.value })}
              />
              {showNewErr && <p id="pw-new-error" className="text-xs text-destructive">{pwErrors.newPassword}</p>}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pw-confirm">{t("confirmPassword")}</Label>
              <Input
                ref={pwConfirmRef}
                id="pw-confirm"
                type="password"
                autoComplete="new-password"
                value={pw.confirm}
                aria-invalid={showConfirmErr ? true : false}
                aria-describedby={showConfirmErr ? "pw-confirm-error" : undefined}
                onBlur={() => setPwTouched((x) => ({ ...x, confirm: true }))}
                onChange={(e) => setPw({ ...pw, confirm: e.target.value })}
              />
              {showConfirmErr && <p id="pw-confirm-error" className="text-xs text-destructive">{pwErrors.confirm}</p>}
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={savingPw}>
              {savingPw && <Loader2 className="animate-spin" />}
              {t("changePassword")}
            </Button>
          </div>
        </form>
      </Section>
    </div>
  );
}
