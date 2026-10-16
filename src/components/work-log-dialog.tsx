"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";

const NONE = "__none__";

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type TaskOption = { id: number; key: string; title: string };

/**
 * Log time against a task (`taskKey`) or, from the project hours tab, against a project
 * with an optional task picked from `tasks`.
 */
export function WorkLogDialog({
  open,
  onOpenChange,
  taskKey,
  projectKey,
  tasks,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  taskKey?: string;
  projectKey?: string;
  tasks?: TaskOption[];
}) {
  const t = useTranslations("workLogs");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [hours, setHours] = useState("1");
  const [workDate, setWorkDate] = useState(today);
  const [note, setNote] = useState("");
  const [taskId, setTaskId] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const h = Number(hours);
  const invalid = !Number.isFinite(h) || h < 0.25 || h > 24;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (invalid || !workDate) return;
    setPending(true);
    try {
      const body = { hours: h, workDate, note: note.trim() || null };
      if (taskKey) await api(`/tasks/${taskKey}/work-logs`, { body });
      else await api(`/projects/${projectKey}/work-logs`, { body: { ...body, taskId } });
      toast.success(t("created", { hours: h }));
      onOpenChange(false);
      setNote("");
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("logTitle")}</DialogTitle>
        </DialogHeader>
        <form id="work-log-form" onSubmit={submit} className="grid gap-4">
          {!taskKey && tasks && (
            <div className="grid gap-2">
              <Label>{t("task")}</Label>
              <Select value={taskId ? String(taskId) : NONE} onValueChange={(v) => setTaskId(v === NONE ? null : Number(v))}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value={NONE}>{t("noTask")}</SelectItem>
                  {tasks.map((task) => (
                    <SelectItem key={task.id} value={String(task.id)}>
                      <span className="font-mono text-xs text-muted-foreground">{task.key}</span>
                      <span className="truncate">{task.title}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="wl-hours">{t("hours")}</Label>
              <Input
                id="wl-hours"
                type="number"
                inputMode="decimal"
                min={0.25}
                max={24}
                step={0.25}
                autoFocus
                value={hours}
                aria-invalid={invalid}
                onChange={(e) => setHours(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="wl-date">{t("date")}</Label>
              <Input id="wl-date" type="date" max={today()} value={workDate} onChange={(e) => setWorkDate(e.target.value)} />
            </div>
          </div>
          {invalid && <p className="-mt-2 text-xs text-destructive">{t("invalidHours")}</p>}
          <div className="grid gap-2">
            <Label htmlFor="wl-note">{t("note")}</Label>
            <Textarea id="wl-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="work-log-form" disabled={pending || invalid}>
            {pending && <Loader2 className="animate-spin" />}
            {t("log")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
