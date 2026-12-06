"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Archive, ArrowLeft, BookMarked, Check, ChevronRight, Copy, ExternalLink, FileSpreadsheet, FileText, Link2, Loader2, Lock, Mail, MoreHorizontal, Plus, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { DistillTaskDocDialog } from "@/components/docs/distill-task-doc-dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ActivityFeed } from "@/components/activity-feed";
import { EmptyState } from "@/components/empty-state";
import { ExternalPartyPicker } from "@/components/external-party-picker";
import { MetaSelect } from "@/components/meta-select";
import { UserAvatar } from "@/components/user-avatar";
import { ParentTaskPicker } from "@/components/tasks/parent-task-picker";
import { UserPicker } from "@/components/user-picker";
import type { ActivityDTO } from "@/server/services/activity";
import type { CommentDTO } from "@/server/services/comments";
import type { TaskDTO } from "@/server/services/tasks";
import { api } from "@/lib/api-client";
import type { SourceRef } from "@/db/schema";
import { formatDisciplineLabel, selectableDisciplines } from "@/lib/doc-engineering";
import { daysFromToday } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import type { HandoffDTO } from "@/server/services/handoffs";
import type { LinkedDoc } from "@/server/services/task-docs";
import type { CustomFieldDef } from "@/server/services/custom-fields";
import type { AttachmentDTO } from "@/server/services/attachments";
import type { LabelDTO } from "@/server/services/labels";
import type { MilestoneDTO } from "@/server/services/milestones";
import type { DependenciesDTO } from "@/server/services/task-relations";
import type { WorkLogDTO } from "@/server/services/work-logs";
import { Comments } from "./comments";
import { Dependencies } from "./dependencies";
import { DescriptionEditor } from "./description-editor";
import { Handoffs } from "./handoffs";
import { Subtasks } from "./subtasks";
import { CustomFieldsCard, LabelsField, MilestoneField, ParentLink, TimeSummary, WorkLogList } from "./task-extras";
import { MOBILE_ATTACHMENT_UPLOADED_EVENT, MOBILE_OPEN_FOLLOW_UP_EVENT, MobileQuickActions } from "@/components/mobile-quick-actions";
import { TaskAttachments } from "./task-attachments";
import { useAppData } from "@/components/app-data";
import { RichTextView } from "@/components/rich-text/viewer";
import { markdownToTiptap } from "@/lib/markdown";

export type TaskMember = { id: number; username: string; displayName: string; avatarColor: string | null };
export type TaskFollowUp = { id: number; summary: string; detail: string | null; createdAt: Date | string; author: TaskMember | null; sourceRef?: SourceRef | null; viaAgent?: boolean };
export type TaskClosure = { id: number; category: string; result: string; evidence: ClosureEvidence[]; createdAt: Date | string; actor: TaskMember | null };
type ClosureEvidence = { kind: "doc" | "attachment" | "url"; id?: number; url?: string; label?: string };
type Props = {
  task: TaskDTO & { canEdit: boolean };
  members: TaskMember[];
  extras: {
    labels: LabelDTO[];
    projectLabels: LabelDTO[];
    customFields: CustomFieldDef[];
    milestones: MilestoneDTO[];
    canManage: boolean;
    parent: { key: string; title: string } | null;
  };
  secondarySlot: React.ReactNode;
  timeSlot: React.ReactNode;
  linkedDocsSlot: React.ReactNode;
};

export function TaskDetail({ task, members, extras, secondarySlot, timeSlot, linkedDocsSlot }: Props) {
  const t = useTranslations("tasks");
  const locale = useLocale();
  const tc = useTranslations("common");
  const tl = useTranslations("labels");
  const router = useRouter();
  const { meta } = useAppData();
  const searchParams = useSearchParams();
  const returnView = searchParams.get("from");
  const projectPath = "/projects/" + encodeURIComponent(task.project.key);
  const backHref = returnView && (returnView === projectPath || returnView.startsWith(projectPath + "?")) ? returnView : null;
  const apiError = useApiError();
  const archived = task.project.status === "archived";
  const editable = task.canEdit && !archived;
  const [saving, setSaving] = useState<string | null>(null);
  const [closureStatus, setClosureStatus] = useState<number | null>(null);
  const [distillOpen, setDistillOpen] = useState(false);
  const [attNonce, setAttNonce] = useState(0);

  useEffect(() => {
    const onUploaded = (e: Event) => {
      const detail = (e as CustomEvent<{ taskKey?: string }>).detail;
      if (!detail?.taskKey || detail.taskKey === task.key) {
        setAttNonce((n) => n + 1);
      }
    };
    window.addEventListener(MOBILE_ATTACHMENT_UPLOADED_EVENT, onUploaded);
    return () => window.removeEventListener(MOBILE_ATTACHMENT_UPLOADED_EVENT, onUploaded);
  }, [task.key]);

  async function patch(field: string, body: Record<string, unknown>) {
    setSaving(field);
    try {
      await api(`/tasks/${task.key}`, { method: "PATCH", body });
      router.refresh();
      return true;
    } catch (err) {
      apiError.show(err);
      return false;
    } finally {
      setSaving(null);
    }
  }

  const closed = task.status.category === "done" || task.status.category === "cancelled";
  const getStatusCategory = (statusId: number) => meta.statuses.find((s) => s.id === statusId)?.category ?? null;
  const closeCategory = closureStatus ? getStatusCategory(closureStatus) : null;

  return (
    <div className="mx-auto w-full max-w-7xl p-4 pb-20 sm:p-6 sm:pb-20 md:pb-6 lg:p-8">
      {backHref && <Link href={backHref} scroll={false} className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"><ArrowLeft className="size-4" />{t("table.returnToView")}</Link>}
      <nav className="mb-5 flex items-center gap-1.5 text-sm text-muted-foreground">
        <Link href="/tasks" className="hover:text-foreground">
          {t("title")}
        </Link>
        <ChevronRight className="size-3.5 opacity-50" />
        <Link href={`/projects/${task.project.key}`} className="flex items-center gap-1.5 hover:text-foreground">
          <span
            className="size-2 rounded-[3px] ring-1 ring-black/10 dark:ring-white/15"
            style={{ backgroundColor: task.project.color ?? "var(--primary)" }}
          />
          {task.project.name}
        </Link>
        <ChevronRight className="size-3.5 opacity-50" />
        <span className="font-mono text-xs text-foreground">{task.key}</span>
      </nav>

      {(archived || !task.canEdit) && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {archived ? <Archive className="size-4" /> : <Lock className="size-4" />}
          {archived ? (
            <ArchivedNotice />
          ) : (
            t("detail.readOnly")
          )}
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <div className="grid min-w-0 gap-3">
            <ParentLink parent={extras.parent} />
            <div className="flex min-w-0 items-start gap-3">
              <TitleEditor key={task.title} task={task} editable={editable} onSave={(title) => patch("title", { title })} />
              <TaskMenu task={task} editable={editable} onDistill={() => setDistillOpen(true)} />
            </div>
          </div>
          {task.isOverdue && (
            <p className="-mt-3 text-sm font-medium text-destructive">
              {t("detail.overdueBy", { days: -daysFromToday(task.dueDate!) })}
            </p>
          )}
          {!closed && !task.isOverdue && task.dueDate && daysFromToday(task.dueDate) <= 7 && (
            <p className="-mt-3 text-sm text-muted-foreground">{t("detail.dueIn", { days: daysFromToday(task.dueDate) })}</p>
          )}
          <DescriptionEditor
            key={task.description ?? ""}
            taskKey={task.key}
            description={task.description}
            editable={editable}
            onSave={async (description) => { await patch("description", { description }); }}
          />
          <TaskPlan task={task} editable={editable} onSave={(field, value) => { void patch(field, { [field]: value }); }} />
          {secondarySlot}
        </div>

        <aside className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-xl border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="text-sm font-medium">{t("detail.details")}</h2>
              {saving && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
            </div>
            <dl className="divide-y text-sm">
              <Field label={t("fields.status")}>
                <MetaSelect kind="status" value={task.status.id} disabled={!editable} onChange={(v) => {
                  if (!v) return;
                  const nextCategory = getStatusCategory(v);
                  const entersClosedCategory = (nextCategory === "done" || nextCategory === "cancelled") && nextCategory !== task.status.category;
                  if (entersClosedCategory) setClosureStatus(v);
                  else void patch("status", { statusId: v });
                }} size="sm" className="border-transparent shadow-none hover:bg-muted" />
              </Field>
              <Field label={t("fields.priority")}>
                <MetaSelect kind="priority" allowNone value={task.priority?.id} disabled={!editable} onChange={(v) => patch("priority", { priorityId: v })} size="sm" className="border-transparent shadow-none hover:bg-muted" />
              </Field>
              <Field label={t("fields.type")}>
                <MetaSelect kind="type" allowNone value={task.type?.id} disabled={!editable} onChange={(v) => patch("type", { typeId: v })} size="sm" className="border-transparent shadow-none hover:bg-muted" />
              </Field>
              <Field label={t("fields.discipline")}>
                <Select value={task.discipline ?? "__none__"} disabled={!editable} onValueChange={(v) => void patch("discipline", { discipline: v === "__none__" ? null : v })}>
                  <SelectTrigger size="sm" className="h-7 w-full border-transparent shadow-none hover:bg-muted">
                    <SelectValue placeholder={tc("none")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{tc("none")}</SelectItem>
                    {selectableDisciplines(meta.disciplines, task.discipline).map((d) => (
                      <SelectItem key={d.code} value={d.code}>
                        {formatDisciplineLabel(d, locale)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("fields.parent")}>
                <ParentTaskPicker
                  projectKeyOrId={task.project.key}
                  excludeTaskId={task.id}
                  value={task.parent ? { id: task.parent.id, key: task.parent.key, title: task.parent.title } : null}
                  disabled={!editable}
                  placeholder={t("fields.noParent")}
                  variant="ghost"
                  className="h-7 px-1.5"
                  onChange={(p) => void patch("parent", { parentId: p?.id ?? null })}
                />
              </Field>
              <Field label={t("fields.assignee")}>
                <UserPicker users={members} value={task.assignee?.id} disabled={!editable} onChange={(v) => patch("assignee", { assigneeId: v })} variant="ghost" className="h-7" />
              </Field>
              <Field label={t("fields.reviewer")}>
                <UserPicker users={members} value={task.reviewer?.id} disabled={!editable} onChange={(v) => patch("reviewer", { reviewerId: v })} placeholder={tc("none")} variant="ghost" className="h-7" />
              </Field>
              <Field label={t("fields.startDate")}>
                <DateField value={task.startDate} max={task.dueDate} disabled={!editable} onChange={(v) => patch("startDate", { startDate: v })} />
              </Field>
              <Field label={t("fields.dueDate")}>
                <DateField value={task.dueDate} min={task.startDate} disabled={!editable} danger={task.isOverdue} onChange={(v) => patch("dueDate", { dueDate: v })} />
              </Field>
              <Field label={t("fields.externalParty")}>
                <ExternalPartyPicker
                  projectId={task.project.id}
                  value={task.externalPartyId}
                  waitingOn={task.waitingOn}
                  disabled={!editable}
                  variant="ghost"
                  className="h-7 px-1.5"
                  onChange={({ externalPartyId, waitingOn }) => void patch("externalParty", { externalPartyId, waitingOn })}
                />
              </Field>
              <Field label={t("fields.waitingSince")}>
                <DateField value={task.waitingSince} disabled={!editable} onChange={(v) => patch("waitingSince", { waitingSince: v })} />
              </Field>
              <Field label={t("fields.nextFollowUpDate")}>
                <DateField value={task.nextFollowUpDate} disabled={!editable} onChange={(v) => patch("nextFollowUpDate", { nextFollowUpDate: v })} />
              </Field>
              <Field label={t("fields.milestone")}>
                <MilestoneField value={task.milestone?.id ?? null} milestones={extras.milestones} disabled={!editable} onChange={(v) => patch("milestone", { milestoneId: v })} />
              </Field>
              <Field label={tl("title")}>
                <LabelsField taskKey={task.key} projectKey={task.project.key} value={extras.labels} available={extras.projectLabels} editable={editable} />
              </Field>
            </dl>
            {task.waitingSince && !closed && <WaitingDays date={task.waitingSince} />}
          </div>
          <details className="rounded-xl border bg-card">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium">{t("timeSection")}</summary>
            <div className="space-y-4 border-t p-4">
              <dl className="text-sm">
                <Field label={t("fields.estimate")}>
                  <EstimateField value={task.estimateHours} disabled={!editable} onChange={(v) => patch("estimate", { estimateHours: v })} />
                </Field>
              </dl>
              {timeSlot}
            </div>
          </details>
          {task.sourceRef && <SourceRefCard sourceRef={task.sourceRef} />}
          <CustomFieldsCard taskKey={task.key} defs={extras.customFields} values={task.customFields} members={members} editable={editable} />
          {linkedDocsSlot}
          <TaskAttachments key={attNonce} taskKey={task.key} editable={editable} />
          <MetaFooter task={task} />
        </aside>
      </div>
      {closureStatus !== null && <ClosureDialog
        open
        taskKey={task.key}
        category={closeCategory}
        openSubtaskCount={task.subtasks ? Math.max(0, task.subtasks.total - task.subtasks.done) : 0}
        pending={saving === "status"}
        onCancel={() => setClosureStatus(null)}
        onSubmit={async (closure, distillAfter) => {
          if (await patch("status", { statusId: closureStatus, closure })) {
            setClosureStatus(null);
            if (distillAfter) setDistillOpen(true);
          }
        }}
      />}
      {distillOpen && (
        <DistillTaskDocDialog
          open={distillOpen}
          onOpenChange={setDistillOpen}
          taskKey={task.key}
          taskTitle={task.title}
          projectId={task.project.id}
        />
      )}
      <MobileQuickActions
        mode="task"
        taskKey={task.key}
        editable={editable}
        onAttachmentUploaded={() => setAttNonce((n) => n + 1)}
      />
    </div>
  );
}

export function TaskSecondaryMainClient({
  task,
  members,
  editable,
  subtasks,
  dependencies,
  comments,
  handoffs,
  followUps,
  closures,
  activity,
}: {
  task: TaskDTO;
  members: TaskMember[];
  editable: boolean;
  subtasks: TaskDTO[];
  dependencies: DependenciesDTO;
  comments: CommentDTO[];
  handoffs: HandoffDTO[];
  followUps: TaskFollowUp[];
  closures: TaskClosure[];
  activity: ActivityDTO[];
}) {
  const t = useTranslations("tasks");
  const tc = useTranslations("common");
  const th = useTranslations("handoffs");
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const initialTab =
    requestedTab === "handoffs" || requestedTab === "followUps" || requestedTab === "closures"
      ? requestedTab
      : "comments";
  const [activeTab, setActiveTab] = useState(initialTab);
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);

  if (prevInitialTab !== initialTab) {
    setPrevInitialTab(initialTab);
    setActiveTab(initialTab);
  }

  useEffect(() => {
    const syncHash = () => {
      if (/^#comment-\d+$/.test(window.location.hash)) {
        setActiveTab("comments");
      }
    };
    const frame = window.requestAnimationFrame(syncHash);
    const onOpenFollowUp = (e: Event) => {
      const detail = (e as CustomEvent<{ taskKey?: string }>).detail;
      if (detail?.taskKey && detail.taskKey !== task.key) return;
      setActiveTab("followUps");
      window.requestAnimationFrame(() => {
        const section = document.getElementById("task-follow-ups-section");
        section?.scrollIntoView({ behavior: "smooth", block: "start" });
        const input = document.getElementById("task-follow-up-summary") as HTMLInputElement | null;
        input?.focus();
      });
    };
    window.addEventListener("hashchange", syncHash);
    window.addEventListener(MOBILE_OPEN_FOLLOW_UP_EVENT, onOpenFollowUp);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", syncHash);
      window.removeEventListener(MOBILE_OPEN_FOLLOW_UP_EVENT, onOpenFollowUp);
    };
  }, [task.key]);

  return (
    <>
      <Subtasks taskId={task.id} taskKey={task.key} projectKey={task.project.key} subtasks={subtasks} members={members} editable={editable} />
      <Dependencies task={task} deps={dependencies} editable={editable} />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="comments">
            {t("detail.comments")}
            {comments.length > 0 && <span className="ml-1 text-xs text-muted-foreground tabular">{comments.length}</span>}
          </TabsTrigger>
          <TabsTrigger value="handoffs">
            {th("title")}
            {handoffs.length > 0 && <span className="ml-1 text-xs text-muted-foreground tabular">{handoffs.length}</span>}
          </TabsTrigger>
          <TabsTrigger value="followUps">
            {t("followUps.title")}
            {followUps.length > 0 && <span className="ml-1 text-xs text-muted-foreground tabular">{followUps.length}</span>}
          </TabsTrigger>
          <TabsTrigger value="closures">
            {t("closures.title")}
            {closures.length > 0 && <span className="ml-1 text-xs text-muted-foreground tabular">{closures.length}</span>}
          </TabsTrigger>
          <TabsTrigger value="history">{t("detail.history")}</TabsTrigger>
        </TabsList>
        <TabsContent value="comments" className="pt-4">
          <Comments taskKey={task.key} projectKey={task.project.key} comments={comments} members={members} canComment={editable} />
        </TabsContent>
        <TabsContent value="handoffs" className="pt-4">
          <Handoffs taskKey={task.key} handoffs={handoffs} members={members} canCreate={editable} />
        </TabsContent>
        <TabsContent id="task-follow-ups-section" value="followUps" className="scroll-mt-16 pt-4">
          <FollowUps taskKey={task.key} items={followUps} editable={editable} taskFields={{ nextAction: task.nextAction, waitingOn: task.waitingOn, nextFollowUpDate: task.nextFollowUpDate }} />
        </TabsContent>
        <TabsContent value="closures" className="pt-4">
          <ClosureHistory items={closures} taskKey={task.key} taskTitle={task.title} projectId={task.project.id} editable={editable} />
        </TabsContent>
        <TabsContent value="history" className="pt-4">
          {activity.length ? (
            <ActivityFeed items={activity} />
          ) : (
            <EmptyState compact description={tc("none")} />
          )}
        </TabsContent>
      </Tabs>
    </>
  );
}

export function TaskTimeDetailsClient({
  taskKey,
  estimateHours,
  editable,
  canManage,
  workLogs,
}: {
  taskKey: string;
  estimateHours: number | null;
  editable: boolean;
  canManage: boolean;
  workLogs: { items: WorkLogDTO[]; totalHours: number };
}) {
  return (
    <>
      <TimeSummary taskKey={taskKey} logged={workLogs.totalHours} estimate={estimateHours} editable={editable} />
      <WorkLogList items={workLogs.items} canManage={canManage && editable} />
    </>
  );
}

function TaskPlan({ task, editable, onSave }: { task: TaskDTO; editable: boolean; onSave: (field: string, value: string | null) => void }) {
  const t = useTranslations("tasks");
  const latestSummary = task.latestProgress?.summary ?? null;
  const plan = [
    { key: "nextAction", label: t("fields.nextAction"), value: task.nextAction },
    { key: "waitingOn", label: t("fields.waitingOn"), value: task.waitingOn },
    { key: "completionCriteria", label: t("fields.completionCriteria"), value: task.completionCriteria },
  ];
  return (
    <section className="rounded-xl border bg-card p-4">
      <h2 className="mb-3 text-sm font-semibold">{t("plan.title")}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {plan.map(({ key, label, value }) => (
          <label key={key} className="grid gap-1.5 text-xs text-muted-foreground">
            <span>{label}</span>
            {editable ? (
              <Textarea
                key={`${key}:${value ?? ""}`}
                defaultValue={value ?? ""}
                maxLength={key === "completionCriteria" ? 20_000 : key === "waitingOn" ? 200 : 500}
                rows={key === "completionCriteria" ? 3 : 2}
                placeholder={t("plan.empty")}
                className="resize-y text-sm text-foreground"
                onBlur={(e) => {
                  const next = e.currentTarget.value.trim() || null;
                  if (next !== value) onSave(key, next);
                }}
              />
            ) : (
              <p className="whitespace-pre-wrap text-sm text-foreground">{value || <span className="text-muted-foreground">{t("plan.empty")}</span>}</p>
            )}
          </label>
        ))}
      </div>
      {(editable || latestSummary) && (
        <div className="mt-3 border-t pt-3">
          <label className="grid gap-1.5 text-xs text-muted-foreground">
            <span>{t("plan.latestProgress")}</span>
            {editable ? (
              <Textarea
                key={`latestProgressSummary:${latestSummary ?? ""}`}
                defaultValue={latestSummary ?? ""}
                maxLength={500}
                rows={2}
                placeholder={t("plan.empty")}
                className="resize-y text-sm text-foreground"
                onBlur={(e) => {
                  const next = e.currentTarget.value.trim() || null;
                  if (next !== latestSummary) onSave("latestProgressSummary", next);
                }}
              />
            ) : (
              <p className="whitespace-pre-wrap text-sm text-foreground">{latestSummary}</p>
            )}
          </label>
        </div>
      )}
    </section>
  );
}

function FollowUps({ taskKey, items, editable, taskFields }: { taskKey: string; items: TaskFollowUp[]; editable: boolean; taskFields: { nextAction: string | null; waitingOn: string | null; nextFollowUpDate: string | null } }) {
  const t = useTranslations("tasks.followUps");
  const format = useFormatter();
  const router = useRouter();
  const apiError = useApiError();
  const [summary, setSummary] = useState("");
  const [detail, setDetail] = useState("");
  const [nextAction, setNextAction] = useState(taskFields.nextAction ?? "");
  const [waitingOn, setWaitingOn] = useState(taskFields.waitingOn ?? "");
  const [nextFollowUpDate, setNextFollowUpDate] = useState(taskFields.nextFollowUpDate ?? "");
  const [changed, setChanged] = useState<Set<string>>(() => new Set());
  const [pending, setPending] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!summary.trim() || !detail.trim()) return;
    setPending(true);
    try {
      await api(`/tasks/${taskKey}/follow-ups`, {
        body: {
          summary: summary.trim(),
          detail: detail.trim(),
          ...(changed.has("nextAction") ? { nextAction: nextAction.trim() || null } : {}),
          ...(changed.has("waitingOn") ? { waitingOn: waitingOn.trim() || null } : {}),
          ...(changed.has("nextFollowUpDate") ? { nextFollowUpDate: nextFollowUpDate || null } : {}),
        },
      });
      setSummary(""); setDetail("");
      setChanged(new Set());
      router.refresh();
    } catch (err) { apiError.show(err); }
    finally { setPending(false); }
  }
  const fmt = (date: Date | string) => format.dateTime(new Date(date), { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="space-y-4">
      {editable && <form onSubmit={submit} className="grid gap-3 rounded-xl border bg-card p-4">
        <h2 className="text-sm font-semibold">{t("new")}</h2>
        <div className="grid gap-1.5"><Label htmlFor="task-follow-up-summary">{t("summary")}</Label><Input id="task-follow-up-summary" value={summary} onChange={(e) => setSummary(e.target.value)} required maxLength={500} /></div>
        <div className="grid gap-1.5"><Label>{t("detail")}</Label><Textarea value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} required maxLength={20_000} /></div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5"><Label>{t("nextAction")}</Label><Input value={nextAction} maxLength={500} onChange={(e) => { setNextAction(e.target.value); setChanged((fields) => new Set(fields).add("nextAction")); }} /></div>
          <div className="grid gap-1.5"><Label>{t("waitingOn")}</Label><Input value={waitingOn} maxLength={200} onChange={(e) => { setWaitingOn(e.target.value); setChanged((fields) => new Set(fields).add("waitingOn")); }} /></div>
          <div className="grid gap-1.5"><Label>{t("nextDate")}</Label><Input type="date" value={nextFollowUpDate} onChange={(e) => { setNextFollowUpDate(e.target.value); setChanged((fields) => new Set(fields).add("nextFollowUpDate")); }} /></div>
        </div>
        <div><Button type="submit" size="sm" disabled={pending || !summary.trim() || !detail.trim()}>{pending ? <Loader2 className="animate-spin" /> : <Plus />}{t("submit")}</Button></div>
      </form>}
      {items.length ? <ol className="space-y-3">{items.map((item) => <li key={item.id} className="min-w-0 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="font-medium">{item.summary}</h3><time className="text-xs text-muted-foreground">{fmt(item.createdAt)}</time></div>
        {item.detail && <RichTextView content={markdownToTiptap(item.detail)} className="mt-2 break-words text-sm text-muted-foreground" />}
        {item.sourceRef && <SourceRefInline sourceRef={item.sourceRef} />}
        <p className="mt-2 text-xs text-muted-foreground">{item.author?.displayName ?? "—"}</p>
      </li>)}</ol> : <EmptyState compact description={t("empty")} />}
    </div>
  );
}

function ClosureHistory({
  items,
  taskKey,
  taskTitle,
  projectId,
  editable,
}: {
  items: TaskClosure[];
  taskKey: string;
  taskTitle: string;
  projectId: number;
  editable: boolean;
}) {
  const t = useTranslations("tasks.closures");
  const td = useTranslations("docs.distill");
  const format = useFormatter();
  const [distillOpen, setDistillOpen] = useState(false);
  if (!items.length) return <EmptyState compact description={t("empty")} />;
  return (
    <>
      <ol className="space-y-3">
        {items.map((item) => (
          <li key={item.id} className="rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-xs font-medium uppercase text-muted-foreground">{t(item.category === "cancelled" ? "cancelled" : "done")}</p>
              <time className="text-xs text-muted-foreground">{format.dateTime(new Date(item.createdAt), { dateStyle: "medium", timeStyle: "short" })}</time>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm">{item.result}</p>
            {item.evidence.length > 0 && (
              <ul className="mt-3 space-y-1">
                {item.evidence.map((e, i) => (
                  <li key={`${e.kind}-${e.id ?? e.url}-${i}`} className="text-sm">
                    {e.url ? (
                      <a href={e.url} target="_blank" rel="noreferrer" className="text-primary underline">{e.label || e.url}</a>
                    ) : e.kind === "doc" && e.id ? (
                      <Link href={`/docs/${e.id}`} className="text-primary underline">{e.label || t("evidenceItem", { kind: e.kind, id: e.id })}</Link>
                    ) : e.kind === "attachment" && e.id ? (
                      <a href={`/api/v1/attachments/${e.id}?download=1`} className="text-primary underline">{e.label || t("evidenceItem", { kind: e.kind, id: e.id })}</a>
                    ) : (
                      <span>{e.label || t("evidenceItem", { kind: e.kind, id: e.id ?? "" })}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">{item.actor?.displayName ?? "—"}</p>
              {editable && (
                <Button variant="ghost" size="xs" onClick={() => setDistillOpen(true)}>
                  <BookMarked className="size-3.5" />
                  {td("button")}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
      {distillOpen && (
        <DistillTaskDocDialog
          open={distillOpen}
          onOpenChange={setDistillOpen}
          taskKey={taskKey}
          taskTitle={taskTitle}
          projectId={projectId}
        />
      )}
    </>
  );
}

function ClosureDialog({
  open,
  taskKey,
  category,
  openSubtaskCount = 0,
  pending,
  onCancel,
  onSubmit,
}: {
  open: boolean;
  taskKey: string;
  category: string | null;
  openSubtaskCount?: number;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (value: { result: string; evidence: ClosureEvidence[] }, distillAfter: boolean) => void;
}) {
  const t = useTranslations("tasks.closures");
  const td = useTranslations("docs.distill");
  const tc = useTranslations("common");
  const [result, setResult] = useState("");
  const [docs, setDocs] = useState<LinkedDoc[]>([]);
  const [docIds, setDocIds] = useState<number[]>([]);
  const [attachments, setAttachments] = useState<AttachmentDTO[]>([]);
  const [attachmentIds, setAttachmentIds] = useState<number[]>([]);
  const [url, setUrl] = useState("");
  const [distillAfter, setDistillAfter] = useState(false);
  useEffect(() => {
    if (!open) return;
    api<LinkedDoc[]>(`/tasks/${taskKey}/docs`).then(setDocs).catch(() => setDocs([]));
    api<AttachmentDTO[]>(`/tasks/${taskKey}/attachments`).then(setAttachments).catch(() => setAttachments([]));
  }, [open, taskKey]);
  const title = category === "cancelled" ? t("cancelTitle") : t("doneTitle");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {openSubtaskCount > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              {t("openSubtasksWarning", { count: openSubtaskCount })}
            </div>
          )}
          <div className="grid gap-1.5">
            <Label>{t("result")}</Label>
            <Textarea value={result} onChange={(e) => setResult(e.target.value)} rows={4} autoFocus />
          </div>
          {docs.length > 0 && (
            <fieldset className="grid gap-2">
              <legend className="text-sm font-medium">{t("linkedEvidence")}</legend>
              {docs.map((doc) => (
                <label key={doc.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={docIds.includes(doc.id)} onChange={(e) => setDocIds((ids) => (e.target.checked ? [...ids, doc.id] : ids.filter((id) => id !== doc.id)))} />
                  {doc.title}
                </label>
              ))}
            </fieldset>
          )}
          {attachments.length > 0 && (
            <fieldset className="grid gap-2">
              <legend className="text-sm font-medium">{t("attachmentsEvidence")}</legend>
              {attachments.map((attachment) => (
                <label key={attachment.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={attachmentIds.includes(attachment.id)} onChange={(e) => setAttachmentIds((ids) => (e.target.checked ? [...ids, attachment.id] : ids.filter((id) => id !== attachment.id)))} />
                  <span className="truncate">{attachment.filename}</span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="grid gap-1.5">
            <Label>{t("urlEvidence")}</Label>
            <Input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
          </div>
          <label className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
            <input type="checkbox" checked={distillAfter} onChange={(e) => setDistillAfter(e.target.checked)} />
            <BookMarked className="size-3.5 text-primary" />
            <span>{td("afterClosure")}</span>
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>{tc("cancel")}</Button>
          <Button
            disabled={pending || !result.trim()}
            onClick={() =>
              onSubmit(
                {
                  result: result.trim(),
                  evidence: [
                    ...docs.filter((d) => docIds.includes(d.id)).map((d) => ({ kind: "doc" as const, id: d.id, label: d.title })),
                    ...attachments.filter((a) => attachmentIds.includes(a.id)).map((a) => ({ kind: "attachment" as const, id: a.id, label: a.filename })),
                    ...(url.trim() ? [{ kind: "url" as const, url: url.trim(), label: url.trim() }] : []),
                  ],
                },
                distillAfter,
              )
            }
          >
            {pending ? <Loader2 className="animate-spin" /> : null}
            {t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ArchivedNotice() {
  const t = useTranslations("projects");
  return <>{t("archivedNotice")}</>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 px-2 py-1.5">
      <dt className="pl-2 text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function WaitingDays({ date }: { date: string }) {
  const t = useTranslations("tasks");
  const days = Math.max(0, -daysFromToday(date));
  return <p className="px-4 py-2 text-xs text-muted-foreground">{t("waitingDays", { days })}</p>;
}

function DateField({
  value,
  onChange,
  disabled,
  min,
  max,
  danger,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  disabled?: boolean;
  min?: string | null;
  max?: string | null;
  danger?: boolean;
}) {
  return (
    <Input
      type="date"
      defaultValue={value ?? ""}
      key={value ?? ""}
      min={min ?? undefined}
      max={max ?? undefined}
      disabled={disabled}
      onBlur={(e) => {
        const v = e.target.value || null;
        if (v !== value) onChange(v);
      }}
      className={cn("h-7 border-transparent shadow-none hover:bg-muted dark:bg-transparent", danger && "font-medium text-destructive")}
    />
  );
}

function EstimateField({ value, onChange, disabled }: { value: number | null; onChange: (v: number | null) => void; disabled?: boolean }) {
  return (
    <Input
      type="number"
      min={0}
      step={0.5}
      inputMode="decimal"
      defaultValue={value ?? ""}
      key={String(value)}
      disabled={disabled}
      placeholder="—"
      onBlur={(e) => {
        const raw = e.target.value.trim();
        const v = raw === "" ? null : Number(raw);
        if (v !== null && (Number.isNaN(v) || v < 0)) return;
        if (v !== value) onChange(v);
      }}
      className="h-7 border-transparent shadow-none hover:bg-muted dark:bg-transparent"
    />
  );
}

function MetaFooter({ task }: { task: TaskDTO }) {
  const t = useTranslations("tasks.fields");
  const format = useFormatter();
  const fmt = (d: Date | string) => format.dateTime(new Date(d), { dateStyle: "medium", timeStyle: "short" });
  return (
    <dl className="space-y-2 px-1 text-xs text-muted-foreground">
      <div className="flex items-center justify-between gap-2">
        <dt>{t("creator")}</dt>
        <dd className="flex items-center gap-1.5 text-foreground/80">
          <UserAvatar user={task.creator} size="xs" />
          {task.creator?.displayName ?? "—"}
        </dd>
      </div>
      <div className="flex justify-between gap-2">
        <dt>{t("created")}</dt>
        <dd className="tabular">{fmt(task.createdAt)}</dd>
      </div>
      <div className="flex justify-between gap-2">
        <dt>{t("updated")}</dt>
        <dd className="tabular">{fmt(task.updatedAt)}</dd>
      </div>
      {task.completedAt && (
        <div className="flex justify-between gap-2">
          <dt>{t("completed")}</dt>
          <dd className="tabular">{fmt(task.completedAt)}</dd>
        </div>
      )}
    </dl>
  );
}

function TitleEditor({ task, editable, onSave }: { task: TaskDTO; editable: boolean; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(task.title);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);

  function commit() {
    setEditing(false);
    const v = value.trim();
    if (v && v !== task.title) onSave(v);
    else setValue(task.title);
  }

  if (editing) {
    return (
      <Textarea
        ref={ref}
        value={value}
        rows={1}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
          if (e.key === "Escape") {
            setValue(task.title);
            setEditing(false);
          }
        }}
        className="min-h-0 flex-1 resize-none px-2 py-1 text-xl font-semibold tracking-tight sm:text-2xl md:text-2xl"
      />
    );
  }
  return (
    <h1
      className={cn(
        "flex-1 rounded-md px-2 py-1 text-xl font-semibold tracking-tight break-words sm:text-2xl",
        editable && "-mx-0 cursor-text hover:bg-muted/60",
      )}
      onClick={() => editable && setEditing(true)}
    >
      {task.title}
    </h1>
  );
}

function TaskMenu({ task, editable, onDistill }: { task: TaskDTO & { canEdit: boolean }; editable: boolean; onDistill: () => void }) {
  const t = useTranslations("tasks.detail");
  const td = useTranslations("docs.distill");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [strategy, setStrategy] = useState<"promote" | "cascade">("promote");
  const activeSubtasks = task.subtasks?.total ?? 0;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={tc("actions")}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {editable && (
            <DropdownMenuItem onSelect={onDistill}>
              <BookMarked />
              {td("button")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onSelect={() => {
              void navigator.clipboard?.writeText(window.location.href);
              toast.success(tc("copied"));
            }}
          >
            <Link2 />
            {t("copyLink")}
          </DropdownMenuItem>
          {task.canEdit && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(true)}>
                <Trash2 />
                {tc("delete")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { key: task.key })}</AlertDialogTitle>
            <AlertDialogDescription>
              {activeSubtasks > 0 ? t("deleteHasSubtasks", { count: activeSubtasks }) : t("deleteBody")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {activeSubtasks > 0 && (
            <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="subtaskStrategy"
                  checked={strategy === "promote"}
                  onChange={() => setStrategy("promote")}
                />
                <span>{t("deleteStrategyPromote")}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-destructive">
                <input
                  type="radio"
                  name="subtaskStrategy"
                  checked={strategy === "cascade"}
                  onChange={() => setStrategy("cascade")}
                />
                <span>{t("deleteStrategyCascade")}</span>
              </label>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              onClick={async (e) => {
                e.preventDefault();
                setPending(true);
                try {
                  await api(activeSubtasks > 0 ? `/tasks/${task.key}?subtaskStrategy=${strategy}` : `/tasks/${task.key}`, { method: "DELETE" });
                  toast.success(t("deleted"));
                  router.replace("/tasks");
                  router.refresh();
                } catch (err) {
                  apiError.show(err);
                  setPending(false);
                }
              }}
            >
              {pending ? tc("deleting") : tc("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}


function safeSourceUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  return /^https?:\/\//i.test(s) || s.startsWith("/") ? s : null;
}

function SourceRefBadge({ kind }: { kind: SourceRef["kind"] }) {
  const t = useTranslations("tasks.sourceRef.kinds");
  const safeKind = kind === "email" || kind === "meeting" || kind === "rfq" || kind === "document" ? kind : "other";
  const Icon = safeKind === "email" ? Mail : safeKind === "meeting" ? Users : safeKind === "rfq" ? FileSpreadsheet : safeKind === "document" ? FileText : Link2;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded border border-primary/25 bg-primary/8 px-1.5 py-0.5 text-[11px] font-medium text-primary">
      <Icon className="size-3" />
      {t(safeKind)}
    </span>
  );
}

function CopySubjectButton({ subject }: { subject: string }) {
  const t = useTranslations("tasks.sourceRef");
  const tc = useTranslations("common");
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="h-6 shrink-0 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
      onClick={() => {
        void navigator.clipboard?.writeText(subject);
        setCopied(true);
        toast.success(tc("copied"));
        setTimeout(() => setCopied(false), 1500);
      }}
      aria-label={t("copySubject")}
      title={t("copySubject")}
    >
      {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
      <span>{t("copySubject")}</span>
    </Button>
  );
}

function SourceRefCard({ sourceRef }: { sourceRef: SourceRef }) {
  const t = useTranslations("tasks.sourceRef");
  const href = safeSourceUrl(sourceRef.url);
  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{t("title")}</h2>
        <SourceRefBadge kind={sourceRef.kind} />
      </div>
      <dl className="mt-2.5 space-y-1.5 text-xs">
        {sourceRef.subject && (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted-foreground">{t("subject")}</dt>
              <CopySubjectButton subject={sourceRef.subject} />
            </div>
            <dd className="break-words font-medium text-foreground">{sourceRef.subject}</dd>
          </div>
        )}
        {sourceRef.sender && (
          <div className="flex items-baseline justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">{t("sender")}</dt>
            <dd className="min-w-0 truncate text-right text-foreground/90" title={sourceRef.sender}>{sourceRef.sender}</dd>
          </div>
        )}
        {sourceRef.date && (
          <div className="flex items-baseline justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">{t("date")}</dt>
            <dd className="font-mono text-foreground/90 tabular">{sourceRef.date}</dd>
          </div>
        )}
        {sourceRef.ref && (
          <div className="flex items-baseline justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">{t("ref")}</dt>
            <dd className="min-w-0 truncate font-mono text-foreground/90" title={sourceRef.ref}>{sourceRef.ref}</dd>
          </div>
        )}
        {href && (
          <div className="pt-1">
            <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
              <ExternalLink className="size-3" />
              <span>{t("openLink")}</span>
            </a>
          </div>
        )}
      </dl>
    </section>
  );
}

function SourceRefInline({ sourceRef }: { sourceRef: SourceRef }) {
  const t = useTranslations("tasks.sourceRef");
  const href = safeSourceUrl(sourceRef.url);
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-muted/35 px-2.5 py-1.5 text-xs">
      <SourceRefBadge kind={sourceRef.kind} />
      {sourceRef.subject && (
        <span className="min-w-0 flex-1 truncate font-medium text-foreground" title={sourceRef.subject}>
          {sourceRef.subject}
        </span>
      )}
      {sourceRef.sender && <span className="truncate text-muted-foreground" title={sourceRef.sender}>{sourceRef.sender}</span>}
      {sourceRef.date && <span className="font-mono text-muted-foreground tabular">{sourceRef.date}</span>}
      {sourceRef.ref && <span className="font-mono text-muted-foreground">{sourceRef.ref}</span>}
      {sourceRef.subject && <CopySubjectButton subject={sourceRef.subject} />}
      {href && (
        <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
          <ExternalLink className="size-3" />
          <span className="sr-only">{t("openLink")}</span>
        </a>
      )}
    </div>
  );
}
