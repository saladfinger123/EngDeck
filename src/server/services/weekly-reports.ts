import "server-only";
import { and, asc, between, eq, gte, inArray, isNull, lt, notInArray, or } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { ApiError } from "../errors";
import { isoDate, logChange, userSummaryColumns } from "./common";
import { assertCanEditContent, assertCanView } from "./projects";
import { htmlText } from "./rich-text";

const W = schema.weeklyReports;

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Monday of the week containing `date` (YYYY-MM-DD, local). */
export function weekStartOf(date: string = isoDate()) {
  const [y, m, d] = date.split("-").map(Number);
  const v = new Date(y, m - 1, d);
  v.setDate(v.getDate() - ((v.getDay() + 6) % 7));
  return ymd(v);
}

export function addDays(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return ymd(new Date(y, m - 1, d + days));
}

const weekParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .transform((v) => weekStartOf(v));

export const weekQuery = z.object({ week: weekParam });

export async function listWeeklyReports(actor: Actor, projectId: number, week: string) {
  await assertCanView(actor, projectId);
  const [reports, members] = await Promise.all([
    db
      .select({ id: W.id, weekStart: W.weekStart, content: W.content, createdAt: W.createdAt, updatedAt: W.updatedAt, user: userSummaryColumns })
      .from(W)
      .innerJoin(schema.users, eq(schema.users.id, W.userId))
      .where(and(eq(W.projectId, projectId), eq(W.weekStart, week)))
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
    weekStart: week,
    weekEnd: addDays(week, 6),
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
  const week = weekStartOf(input.weekStart);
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
export async function weeklyReportDraft(actor: Actor, projectId: number, week: string) {
  await assertCanView(actor, projectId);
  const T = schema.tasks;
  const S = schema.taskStatuses;
  const me = actor.user.id;
  const nextWeek = addDays(week, 7);
  const [y, m, d] = week.split("-").map(Number);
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
