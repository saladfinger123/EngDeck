"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAppData } from "@/components/app-data";
import { UserAvatar } from "@/components/user-avatar";
import { UserPicker } from "@/components/user-picker";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import type { MemberWorkload } from "@/server/services/project-views";

type Role = "owner" | "admin" | "member" | "viewer";
type Member = { id: number; username: string; displayName: string; avatarColor: string | null; title: string | null; role: Role };

export function MembersPanel({
  projectKey,
  members,
  canManage,
  workload = {},
}: {
  projectKey: string;
  members: Member[];
  canManage: boolean;
  workload?: MemberWorkload;
}) {
  const t = useTranslations("projects.membersTab");
  const { users } = useAppData();
  const router = useRouter();
  const apiError = useApiError();
  const [userId, setUserId] = useState<number | null>(null);
  const [role, setRole] = useState<Exclude<Role, "owner">>("member");
  const [pending, setPending] = useState(false);
  const candidates = users.filter((u) => !members.some((m) => m.id === u.id));

  async function call(fn: () => Promise<unknown>) {
    setPending(true);
    try {
      await fn();
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      {canManage && (
        <div className="flex flex-col gap-2 rounded-xl border bg-card p-3 sm:flex-row sm:items-center">
          {candidates.length === 0 ? (
            <p className="px-1 text-sm text-muted-foreground">{t("allMembers")}</p>
          ) : (
            <>
              <UserPicker users={candidates} value={userId} onChange={setUserId} allowNone={false} placeholder={t("selectUser")} className="sm:w-64" />
              <Select value={role} onValueChange={(v) => setRole(v as typeof role)}>
                <SelectTrigger className="sm:w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["admin", "member", "viewer"] as const).map((r) => (
                    <SelectItem key={r} value={r}>
                      {t(`roles.${r}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                disabled={!userId || pending}
                onClick={() =>
                  call(async () => {
                    await api(`/projects/${projectKey}/members`, { body: { userId, role } });
                    setUserId(null);
                  })
                }
              >
                {pending ? <Loader2 className="animate-spin" /> : <UserPlus />}
                {t("add")}
              </Button>
            </>
          )}
        </div>
      )}
      <ul className="divide-y rounded-xl border bg-card">
        {members.map((m) => (
          <li key={m.id} className="flex items-center gap-3 px-4 py-3">
            <UserAvatar user={m} size="md" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{m.displayName}</p>
              <p className="truncate text-xs text-muted-foreground">
                @{m.username}
                {m.title && ` · ${m.title}`}
              </p>
            </div>
            <MemberStats stats={workload[m.id]} />
            {canManage && m.role !== "owner" ? (
              <Select
                value={m.role}
                onValueChange={(v) => call(() => api(`/projects/${projectKey}/members`, { body: { userId: m.id, role: v } }))}
              >
                <SelectTrigger size="sm" className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["admin", "member", "viewer"] as const).map((r) => (
                    <SelectItem key={r} value={r}>
                      {t(`roles.${r}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">{t(`roles.${m.role}`)}</span>
            )}
            {canManage && m.role !== "owner" && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("remove")}
                onClick={() => {
                  if (window.confirm(t("removeConfirm", { name: m.displayName })))
                    void call(() => api(`/projects/${projectKey}/members/${m.id}`, { method: "DELETE" }));
                }}
              >
                <X />
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function MemberStats({ stats }: { stats?: MemberWorkload[number] }) {
  const t = useTranslations("projects.membersTab");
  if (!stats) return null;
  return (
    <div className="hidden items-center gap-3 text-xs text-muted-foreground tabular sm:flex">
      {stats.open > 0 && <span>{t("openTasks", { count: stats.open })}</span>}
      {stats.overdue > 0 && <span className="font-medium text-destructive">{t("overdueTasks", { count: stats.overdue })}</span>}
      {stats.hours30d > 0 && <span>{t("hours30d", { hours: stats.hours30d })}</span>}
    </div>
  );
}
