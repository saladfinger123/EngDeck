import "server-only";
import ExcelJS from "exceljs";
import { and, asc, between, eq, gte, inArray, isNull, lt, notInArray, or } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { ApiError } from "../errors";
import { computeWaitingDays, computeWaitingSlaLevel } from "../webhooks/daily-digest";
import { escapeExcelCell } from "../task-excel-utils";
import { isoDate, logChange, userSummaryColumns, type UserSummary } from "./common";
import { assertCanEditContent, assertCanView, getProject } from "./projects";
import { htmlText } from "./rich-text";
import { dependencyRiskMap } from "./tasks";

const W = schema.weeklyReports;
const T = schema.tasks;
const S = schema.taskStatuses;
const CLOSED = ["done", "cancelled"] as const;

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Start of the week containing `date` (YYYY-MM-DD, local). `weekStartDay`: 0 = Sunday, 1 = Monday (default). */
export function weekStartOf(date: string = isoDate(), weekStartDay: 0 | 1 = 1): string {
  const [y, m, d] = date.split("-").map(Number);
  const v = new Date(y, m - 1, d);
  const offset = weekStartDay === 0 ? v.getDay() : (v.getDay() + 6) % 7;
  v.setDate(v.getDate() - offset);
  return ymd(v);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return ymd(new Date(y, m - 1, d + days));
}

async function projectWeekStartDay(projectId: number): Promise<0 | 1> {
  const [row] = await db
    .select({ weekStartDay: schema.projects.weekStartDay })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId));
  return row?.weekStartDay === 0 ? 0 : 1;
}

const weekParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .transform((v) => weekStartOf(v));

export const weekQuery = z.object({ week: weekParam });

export async function listWeeklyReports(actor: Actor, projectId: number, week?: string) {
  await assertCanView(actor, projectId);
  const weekStartDay = await projectWeekStartDay(projectId);
  const targetWeek = weekStartOf(week, weekStartDay);
  const [reports, members] = await Promise.all([
    db
      .select({ id: W.id, weekStart: W.weekStart, content: W.content, createdAt: W.createdAt, updatedAt: W.updatedAt, user: userSummaryColumns })
      .from(W)
      .innerJoin(schema.users, eq(schema.users.id, W.userId))
      .where(and(eq(W.projectId, projectId), eq(W.weekStart, targetWeek)))
      .orderBy(asc(W.createdAt)),
    db
      .select({ ...userSummaryColumns, role: schema.projectMembers.role })
      .from(schema.projectMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.projectMembers.userId))
      .where(and(eq(schema.projectMembers.projectId, projectId), eq(schema.users.isActive, true)))
      .orderBy(asc(schema.projectMembers.joinedAt)),
  ]);
  const submitted = new Set(reports.map((r) => r.user.id));
  return {
    weekStart: targetWeek,
    weekEnd: addDays(targetWeek, 6),
    weekStartDay,
    reports: reports.map((r) => ({ ...r, isMine: r.user.id === actor.user.id })),
    missing: members.filter((m) => m.role !== "viewer" && !submitted.has(m.id)).map(({ role: _r, ...u }) => (void _r, u)),
  };
}

export type WeeklyReportsDTO = Awaited<ReturnType<typeof listWeeklyReports>>;
export type WeeklyReportDTO = WeeklyReportsDTO["reports"][number];

export const upsertWeeklyReportInput = z.object({
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  content: z.string().max(100_000),
});

export async function upsertMyWeeklyReport(actor: Actor, projectId: number, input: z.infer<typeof upsertWeeklyReportInput>) {
  await assertCanEditContent(actor, projectId);
  const weekStartDay = await projectWeekStartDay(projectId);
  const week = weekStartOf(input.weekStart, weekStartDay);
  const empty = !htmlText(input.content).trim();
  await db.transaction(async (tx) => {
    if (empty) {
      const deleted = await tx
        .delete(W)
        .where(and(eq(W.projectId, projectId), eq(W.userId, actor.user.id), eq(W.weekStart, week)))
        .returning({ id: W.id });
      if (!deleted.length) throw new ApiError("validation_failed", "Content is required", [{ path: "content" }]);
      return;
    }
    const [existing] = await tx
      .select({ id: W.id })
      .from(W)
      .where(and(eq(W.projectId, projectId), eq(W.userId, actor.user.id), eq(W.weekStart, week)));
    const [row] = await tx
      .insert(W)
      .values({ projectId, userId: actor.user.id, weekStart: week, content: input.content })
      .onConflictDoUpdate({
        target: [W.projectId, W.userId, W.weekStart],
        set: { content: input.content, updatedAt: new Date() },
      })
      .returning({ id: W.id });
    if (!existing) {
      await logChange(tx, actor, { entityType: "project", entityId: projectId, projectId, action: "weekly_report", meta: { reportId: row.id, weekStart: week } });
    }
  });
  return listWeeklyReports(actor, projectId, week);
}

/** My tasks in the project for pre-filling a report: finished this week, in progress, and due next week. */
export async function weeklyReportDraft(actor: Actor, projectId: number, week?: string) {
  await assertCanView(actor, projectId);
  const weekStartDay = await projectWeekStartDay(projectId);
  const targetWeek = weekStartOf(week, weekStartDay);
  const me = actor.user.id;
  const nextWeek = addDays(targetWeek, 7);
  const [y, m, d] = targetWeek.split("-").map(Number);
  const from = new Date(y, m - 1, d);
  const to = new Date(y, m - 1, d + 7);
  const rows = await db
    .select({ id: T.id, number: T.number, title: T.title, key: schema.projects.key, category: S.category, completedAt: T.completedAt, dueDate: T.dueDate })
    .from(T)
    .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .innerJoin(S, eq(S.id, T.statusId))
    .where(
      and(
        eq(T.projectId, projectId),
        eq(T.assigneeId, me),
        isNull(T.deletedAt),
        or(
          and(eq(S.category, "done"), gte(T.completedAt, from), lt(T.completedAt, to)),
          inArray(S.category, ["in_progress", "review"]),
          and(notInArray(S.category, ["done", "cancelled"]), between(T.dueDate, nextWeek, addDays(nextWeek, 6))),
        ),
      ),
    )
    .orderBy(asc(T.number));
  const item = (r: (typeof rows)[number]) => ({ key: `${r.key}-${r.number}`, title: r.title });
  return {
    done: rows.filter((r) => r.category === "done").map(item),
    inProgress: rows.filter((r) => r.category === "in_progress" || r.category === "review").map(item),
    upcoming: rows.filter((r) => r.category !== "done" && r.category !== "in_progress" && r.category !== "review").map(item),
  };
}

export type WeeklyReportDraft = Awaited<ReturnType<typeof weeklyReportDraft>>;

export type WeeklyRollupDisciplineItem = {
  discipline: string | null;
  label: string;
  labelEn: string;
  completedCount: number;
  activeCount: number;
  overdueCount: number;
  waitingCount: number;
  hours: number;
};

export type WeeklyRollupMemberItem = {
  user: UserSummary | null;
  completedCount: number;
  activeCount: number;
  overdueCount: number;
  hours: number;
  reportSubmitted: boolean;
  reportSnippet: string | null;
};

export type WeeklyRollupRiskItem = {
  id: number;
  key: string;
  title: string;
  kind: "overdue" | "waiting_escalate" | "dependency_risk";
  dueDate: string | null;
  waitingDays: number;
  assigneeName: string | null;
  detail: string;
};

export type ProjectWeeklyRollup = {
  weekStart: string;
  weekEnd: string;
  weekStartDay: 0 | 1;
  project: {
    id: number;
    key: string;
    name: string;
    color: string | null;
    weekStartDay: 0 | 1;
  };
  summary: {
    completedCount: number;
    activeCount: number;
    overdueCount: number;
    waitingCount: number;
    waitingEscalateCount: number;
    totalHours: number;
  };
  byDiscipline: WeeklyRollupDisciplineItem[];
  byMember: WeeklyRollupMemberItem[];
  risks: WeeklyRollupRiskItem[];
  markdown: string;
};

function mdCell(v: string | number | null | undefined): string {
  return String(v ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/** Aggregates a project-level weekly rollup across tasks, disciplines, members, work logs, weekly reports, and risks. */
export async function projectWeeklyRollup(
  actor: Actor,
  projectRef: string | number,
  week?: string,
): Promise<ProjectWeeklyRollup> {
  const project = await getProject(actor, projectRef);
  const weekStartDay: 0 | 1 = project.weekStartDay === 0 ? 0 : 1;
  const weekStart = weekStartOf(week, weekStartDay);
  const weekEnd = addDays(weekStart, 6);
  const today = isoDate();
  const [y, m, d] = weekStart.split("-").map(Number);
  const from = new Date(y, m - 1, d);
  const to = new Date(y, m - 1, d + 7);

  const [taskRows, disciplineRows, memberRows, workLogRows, reportRows] = await Promise.all([
    db
      .select({
        id: T.id,
        number: T.number,
        title: T.title,
        discipline: T.discipline,
        category: S.category,
        assigneeId: T.assigneeId,
        startDate: T.startDate,
        dueDate: T.dueDate,
        waitingSince: T.waitingSince,
        waitingOn: T.waitingOn,
        externalPartyId: T.externalPartyId,
        completedAt: T.completedAt,
      })
      .from(T)
      .innerJoin(S, eq(S.id, T.statusId))
      .where(and(eq(T.projectId, project.id), isNull(T.deletedAt)))
      .orderBy(asc(T.number)),
    db
      .select({
        code: schema.disciplines.code,
        name: schema.disciplines.name,
        nameEn: schema.disciplines.nameEn,
        sortOrder: schema.disciplines.sortOrder,
      })
      .from(schema.disciplines)
      .orderBy(asc(schema.disciplines.sortOrder), asc(schema.disciplines.code)),
    db
      .select({ ...userSummaryColumns, role: schema.projectMembers.role })
      .from(schema.projectMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.projectMembers.userId))
      .where(and(eq(schema.projectMembers.projectId, project.id), eq(schema.users.isActive, true)))
      .orderBy(asc(schema.projectMembers.joinedAt)),
    db
      .select({
        userId: schema.workLogs.userId,
        taskId: schema.workLogs.taskId,
        hours: schema.workLogs.hours,
      })
      .from(schema.workLogs)
      .where(and(eq(schema.workLogs.projectId, project.id), between(schema.workLogs.workDate, weekStart, weekEnd))),
    db
      .select({ userId: W.userId, content: W.content })
      .from(W)
      .where(and(eq(W.projectId, project.id), eq(W.weekStart, weekStart))),
  ]);

  const openTasks = taskRows.filter((t) => !(CLOSED as readonly string[]).includes(t.category));
  const riskMap = await dependencyRiskMap(
    openTasks.map((t) => ({ id: t.id, startDate: t.startDate, dueDate: t.dueDate, statusCategory: t.category })),
    today,
  );

  const disciplineMeta = new Map(disciplineRows.map((dr) => [dr.code, dr]));
  const taskDisciplineById = new Map(taskRows.map((t) => [t.id, t.discipline ?? null]));

  const missingUserIds = new Set<number>();
  const memberUserById = new Map<number, UserSummary>();
  for (const mRow of memberRows) {
    const { role: _r, ...u } = mRow;
    void _r;
    memberUserById.set(u.id, u);
  }
  for (const t of taskRows) {
    if (t.assigneeId && !memberUserById.has(t.assigneeId)) missingUserIds.add(t.assigneeId);
  }
  for (const wl of workLogRows) {
    if (!memberUserById.has(wl.userId)) missingUserIds.add(wl.userId);
  }
  if (missingUserIds.size > 0) {
    const extraUsers = await db
      .select(userSummaryColumns)
      .from(schema.users)
      .where(inArray(schema.users.id, [...missingUserIds]));
    for (const u of extraUsers) memberUserById.set(u.id, u);
  }

  let completedCount = 0;
  let activeCount = 0;
  let overdueCount = 0;
  let waitingCount = 0;
  let waitingEscalateCount = 0;
  let totalHours = 0;

  const discMap = new Map<string, WeeklyRollupDisciplineItem>();
  const ensureDisc = (code: string | null): WeeklyRollupDisciplineItem => {
    const mapKey = code ?? "__none__";
    let item = discMap.get(mapKey);
    if (!item) {
      const meta = code ? disciplineMeta.get(code) : undefined;
      item = {
        discipline: code,
        label: meta?.name ?? code ?? "未指定专业",
        labelEn: meta?.nameEn?.trim() || meta?.name || code || "Unassigned",
        completedCount: 0,
        activeCount: 0,
        overdueCount: 0,
        waitingCount: 0,
        hours: 0,
      };
      discMap.set(mapKey, item);
    }
    return item;
  };

  const memberMap = new Map<string, WeeklyRollupMemberItem>();
  const ensureMember = (uid: number | null): WeeklyRollupMemberItem => {
    const mapKey = uid == null ? "__unassigned__" : String(uid);
    let item = memberMap.get(mapKey);
    if (!item) {
      item = {
        user: uid == null ? null : (memberUserById.get(uid) ?? null),
        completedCount: 0,
        activeCount: 0,
        overdueCount: 0,
        hours: 0,
        reportSubmitted: false,
        reportSnippet: null,
      };
      memberMap.set(mapKey, item);
    }
    return item;
  };

  for (const mRow of memberRows) {
    if (mRow.role !== "viewer") ensureMember(mRow.id);
  }

  const reportByUser = new Map<number, string>();
  for (const rep of reportRows) {
    const txt = htmlText(rep.content).trim();
    reportByUser.set(rep.userId, txt.length > 200 ? `${txt.slice(0, 197)}...` : txt);
    const mItem = ensureMember(rep.userId);
    mItem.reportSubmitted = true;
    mItem.reportSnippet = reportByUser.get(rep.userId) ?? null;
  }

  const risks: WeeklyRollupRiskItem[] = [];

  for (const t of taskRows) {
    const isClosed = (CLOSED as readonly string[]).includes(t.category);
    const isCompletedThisWeek = t.category === "done" && t.completedAt != null && t.completedAt >= from && t.completedAt < to;
    const isActive = !isClosed;
    const isOverdue = isActive && !!t.dueDate && t.dueDate < today;
    const isWaiting =
      isActive &&
      (t.externalPartyId != null || (t.waitingOn != null && t.waitingOn.trim() !== "") || t.waitingSince != null);
    const wDays = isWaiting ? computeWaitingDays(t.waitingSince, today) : 0;
    const isWaitingEscalate =
      isWaiting && computeWaitingSlaLevel(wDays, project.waitingWarnDays, project.waitingEscalateDays) === "escalate";

    if (isCompletedThisWeek) completedCount++;
    if (isActive) activeCount++;
    if (isOverdue) overdueCount++;
    if (isWaiting) waitingCount++;
    if (isWaitingEscalate) waitingEscalateCount++;

    const discItem = ensureDisc(t.discipline ?? null);
    if (isCompletedThisWeek) discItem.completedCount++;
    if (isActive) discItem.activeCount++;
    if (isOverdue) discItem.overdueCount++;
    if (isWaiting) discItem.waitingCount++;

    const memItem = ensureMember(t.assigneeId ?? null);
    if (isCompletedThisWeek) memItem.completedCount++;
    if (isActive) memItem.activeCount++;
    if (isOverdue) memItem.overdueCount++;

    if (isActive) {
      const key = `${project.key}-${t.number}`;
      const assigneeName = t.assigneeId ? (memberUserById.get(t.assigneeId)?.displayName ?? null) : null;
      const depRisk = riskMap.get(t.id) ?? null;
      if (isWaitingEscalate) {
        risks.push({
          id: t.id,
          key,
          title: t.title,
          kind: "waiting_escalate",
          dueDate: t.dueDate,
          waitingDays: wDays,
          assigneeName,
          detail: `Waiting ${wDays}d on ${t.waitingOn || "external party"} (SLA >= ${project.waitingEscalateDays}d)`,
        });
      } else if (isOverdue) {
        risks.push({
          id: t.id,
          key,
          title: t.title,
          kind: "overdue",
          dueDate: t.dueDate,
          waitingDays: wDays,
          assigneeName,
          detail: `Overdue (due ${t.dueDate})`,
        });
      } else if (depRisk?.atRisk) {
        const firstReason = depRisk.reasons[0];
        risks.push({
          id: t.id,
          key,
          title: t.title,
          kind: "dependency_risk",
          dueDate: t.dueDate,
          waitingDays: wDays,
          assigneeName,
          detail: firstReason ? `Blocked by ${firstReason.key} (${firstReason.reason})` : "Dependency delay risk",
        });
      }
    }
  }

  for (const wl of workLogRows) {
    const hrs = Number(wl.hours);
    if (!Number.isFinite(hrs) || hrs <= 0) continue;
    totalHours += hrs;
    const discCode = wl.taskId != null ? (taskDisciplineById.get(wl.taskId) ?? null) : null;
    ensureDisc(discCode).hours += hrs;
    ensureMember(wl.userId).hours += hrs;
  }

  totalHours = round2(totalHours);
  for (const dItem of discMap.values()) dItem.hours = round2(dItem.hours);
  for (const mItem of memberMap.values()) mItem.hours = round2(mItem.hours);

  const byDiscipline = [...discMap.values()].sort((a, b) => {
    if (a.discipline === null && b.discipline !== null) return 1;
    if (a.discipline !== null && b.discipline === null) return -1;
    const sa = a.discipline ? (disciplineMeta.get(a.discipline)?.sortOrder ?? 999) : 9999;
    const sb = b.discipline ? (disciplineMeta.get(b.discipline)?.sortOrder ?? 999) : 9999;
    if (sa !== sb) return sa - sb;
    return (a.discipline ?? "").localeCompare(b.discipline ?? "");
  });

  const byMember = [...memberMap.values()].sort((a, b) => {
    if (a.user === null && b.user !== null) return 1;
    if (a.user !== null && b.user === null) return -1;
    return (a.user?.displayName ?? "").localeCompare(b.user?.displayName ?? "");
  });

  const riskPriority: Record<WeeklyRollupRiskItem["kind"], number> = {
    waiting_escalate: 0,
    overdue: 1,
    dependency_risk: 2,
  };
  risks.sort((a, b) => riskPriority[a.kind] - riskPriority[b.kind] || b.waitingDays - a.waitingDays || a.key.localeCompare(b.key));
  const topRisks = risks.slice(0, 50);

  const mdLines: string[] = [
    `# ${project.key} ${project.name} — Weekly Rollup (${weekStart} ~ ${weekEnd})`,
    "",
    "## Summary",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Completed (this week) | ${completedCount} |`,
    `| Active tasks | ${activeCount} |`,
    `| Overdue | ${overdueCount} |`,
    `| Waiting external | ${waitingCount} |`,
    `| Waiting SLA escalated | ${waitingEscalateCount} |`,
    `| Logged hours (this week) | ${totalHours} |`,
    "",
    "## By Discipline",
    "",
    "| Discipline | Completed | Active | Overdue | Waiting | Hours |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...byDiscipline.map(
      (dItem) =>
        `| ${mdCell(dItem.discipline ? `${dItem.labelEn} (${dItem.discipline})` : dItem.labelEn)} | ${dItem.completedCount} | ${dItem.activeCount} | ${dItem.overdueCount} | ${dItem.waitingCount} | ${dItem.hours} |`,
    ),
    "",
    "## By Member",
    "",
    "| Member | Completed | Active | Overdue | Hours | Report |",
    "| --- | ---: | ---: | ---: | ---: | --- |",
    ...byMember.map(
      (mItem) =>
        `| ${mdCell(mItem.user?.displayName ?? "Unassigned")} | ${mItem.completedCount} | ${mItem.activeCount} | ${mItem.overdueCount} | ${mItem.hours} | ${mItem.reportSubmitted ? "Submitted" : "Missing"} |`,
    ),
    "",
    "## Risks",
    "",
  ];
  if (topRisks.length === 0) {
    mdLines.push("No active overdue, SLA-escalated, or dependency-risk tasks.");
  } else {
    mdLines.push(
      "| Key | Title | Kind | Assignee | Due | Detail |",
      "| --- | --- | --- | --- | --- | --- |",
      ...topRisks.map(
        (r) =>
          `| ${mdCell(r.key)} | ${mdCell(r.title)} | ${r.kind} | ${mdCell(r.assigneeName ?? "—")} | ${mdCell(r.dueDate ?? "—")} | ${mdCell(r.detail)} |`,
      ),
    );
  }

  return {
    weekStart,
    weekEnd,
    weekStartDay,
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      color: project.color,
      weekStartDay,
    },
    summary: {
      completedCount,
      activeCount,
      overdueCount,
      waitingCount,
      waitingEscalateCount,
      totalHours,
    },
    byDiscipline,
    byMember,
    risks: topRisks,
    markdown: mdLines.join("\n"),
  };
}

function styleHeaderRow(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D4ED8" } };
  row.alignment = { vertical: "middle" };
  row.height = 22;
}

/** Exports a ProjectWeeklyRollup into a multi-sheet ExcelJS workbook buffer. */
export async function exportProjectWeeklyRollupWorkbook(
  rollup: ProjectWeeklyRollup,
  locale = "en",
): Promise<Buffer> {
  const isZh = locale.toLowerCase().startsWith("zh");
  const wb = new ExcelJS.Workbook();
  wb.creator = "EngDeck";
  wb.created = new Date();

  const summarySheet = wb.addWorksheet(isZh ? "周报汇总" : "Summary");
  summarySheet.columns = [
    { header: isZh ? "指标" : "Metric", key: "metric", width: 28 },
    { header: isZh ? "数值" : "Value", key: "value", width: 32 },
  ];
  styleHeaderRow(summarySheet.getRow(1));
  summarySheet.addRows([
    { metric: isZh ? "项目" : "Project", value: escapeExcelCell(`${rollup.project.key} ${rollup.project.name}`) },
    { metric: isZh ? "统计周期" : "Week Range", value: `${rollup.weekStart} ~ ${rollup.weekEnd}` },
    { metric: isZh ? "周起始日" : "Week Start Day", value: rollup.weekStartDay === 0 ? (isZh ? "周日" : "Sunday") : (isZh ? "周一" : "Monday") },
    { metric: isZh ? "本周完成任务" : "Completed This Week", value: rollup.summary.completedCount },
    { metric: isZh ? "进行中任务" : "Active Tasks", value: rollup.summary.activeCount },
    { metric: isZh ? "逾期任务" : "Overdue Tasks", value: rollup.summary.overdueCount },
    { metric: isZh ? "外部等待中" : "Waiting External", value: rollup.summary.waitingCount },
    { metric: isZh ? "等待升级 (SLA)" : "Waiting SLA Escalated", value: rollup.summary.waitingEscalateCount },
    { metric: isZh ? "本周登记工时" : "Logged Hours", value: rollup.summary.totalHours },
  ]);

  const discSheet = wb.addWorksheet(isZh ? "按专业统计" : "By Discipline");
  discSheet.columns = [
    { header: isZh ? "专业" : "Discipline", key: "label", width: 24 },
    { header: isZh ? "专业代码" : "Code", key: "code", width: 16 },
    { header: isZh ? "本周完成" : "Completed", key: "completedCount", width: 14 },
    { header: isZh ? "进行中" : "Active", key: "activeCount", width: 14 },
    { header: isZh ? "逾期" : "Overdue", key: "overdueCount", width: 14 },
    { header: isZh ? "等待中" : "Waiting", key: "waitingCount", width: 14 },
    { header: isZh ? "工时" : "Hours", key: "hours", width: 14 },
  ];
  styleHeaderRow(discSheet.getRow(1));
  for (const d of rollup.byDiscipline) {
    discSheet.addRow({
      label: escapeExcelCell(isZh ? d.label : d.labelEn),
      code: escapeExcelCell(d.discipline ?? ""),
      completedCount: d.completedCount,
      activeCount: d.activeCount,
      overdueCount: d.overdueCount,
      waitingCount: d.waitingCount,
      hours: d.hours,
    });
  }

  const memberSheet = wb.addWorksheet(isZh ? "按成员统计" : "By Member");
  memberSheet.columns = [
    { header: isZh ? "成员" : "Member", key: "name", width: 22 },
    { header: isZh ? "本周完成" : "Completed", key: "completedCount", width: 14 },
    { header: isZh ? "进行中" : "Active", key: "activeCount", width: 14 },
    { header: isZh ? "逾期" : "Overdue", key: "overdueCount", width: 14 },
    { header: isZh ? "工时" : "Hours", key: "hours", width: 14 },
    { header: isZh ? "周报状态" : "Report Status", key: "reportStatus", width: 16 },
    { header: isZh ? "周报摘要" : "Report Snippet", key: "reportSnippet", width: 42 },
  ];
  styleHeaderRow(memberSheet.getRow(1));
  for (const m of rollup.byMember) {
    memberSheet.addRow({
      name: escapeExcelCell(m.user?.displayName ?? (isZh ? "未分配" : "Unassigned")),
      completedCount: m.completedCount,
      activeCount: m.activeCount,
      overdueCount: m.overdueCount,
      hours: m.hours,
      reportStatus: m.reportSubmitted ? (isZh ? "已提交" : "Submitted") : (isZh ? "未提交" : "Missing"),
      reportSnippet: escapeExcelCell(m.reportSnippet ?? ""),
    });
  }

  const riskSheet = wb.addWorksheet(isZh ? "风险项" : "Risks");
  riskSheet.columns = [
    { header: isZh ? "任务编号" : "Key", key: "key", width: 14 },
    { header: isZh ? "任务标题" : "Title", key: "title", width: 34 },
    { header: isZh ? "风险类型" : "Kind", key: "kind", width: 18 },
    { header: isZh ? "负责人" : "Assignee", key: "assignee", width: 18 },
    { header: isZh ? "截止日期" : "Due Date", key: "dueDate", width: 14 },
    { header: isZh ? "等待天数" : "Waiting Days", key: "waitingDays", width: 14 },
    { header: isZh ? "风险详情" : "Detail", key: "detail", width: 44 },
  ];
  styleHeaderRow(riskSheet.getRow(1));
  for (const r of rollup.risks) {
    riskSheet.addRow({
      key: escapeExcelCell(r.key),
      title: escapeExcelCell(r.title),
      kind: r.kind,
      assignee: escapeExcelCell(r.assigneeName ?? ""),
      dueDate: r.dueDate ?? "",
      waitingDays: r.waitingDays,
      detail: escapeExcelCell(r.detail),
    });
  }

  const raw = await wb.xlsx.writeBuffer();
  return Buffer.from(raw);
}
