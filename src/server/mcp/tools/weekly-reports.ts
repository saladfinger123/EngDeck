import "server-only";
import { z } from "zod";
import {
  listWeeklyReports,
  upsertMyWeeklyReport,
  upsertWeeklyReportInput,
  weekStartOf,
  weeklyReportDraft,
} from "../../services/weekly-reports";
import { date, defineTool, ref } from "../define";
import { projectId } from "../resolve";

const person = (u: { username: string; displayName: string } | null | undefined) =>
  u ? `${u.displayName} (@${u.username})` : null;

export const weeklyReportTools = [
  defineTool({
    name: "list_weekly_reports",
    title: "List weekly reports",
    description: "Lists weekly reports for a project for a given week (Monday YYYY-MM-DD). Defaults to the current week.",
    input: {
      project: ref,
      week: date.optional().describe("Any date in the week; normalized to that week's Monday"),
    },
    readOnly: true,
    run: async (actor, a) => {
      const pid = await projectId(actor, a.project);
      const week = weekStartOf(a.week);
      const data = await listWeeklyReports(actor, pid, week);
      return {
        weekStart: data.weekStart,
        weekEnd: data.weekEnd,
        reports: data.reports.map((r) => ({
          id: r.id,
          user: person(r.user),
          content: r.content,
          isMine: r.isMine,
          updatedAt: r.updatedAt,
        })),
        missing: data.missing.map((u) => person(u)),
      };
    },
  }),

  defineTool({
    name: "weekly_report_draft",
    title: "Weekly report draft",
    description:
      "Returns your tasks in the project for pre-filling a report: done this week, in progress / review, and due next week.",
    input: {
      project: ref,
      week: date.optional(),
    },
    readOnly: true,
    run: async (actor, a) => {
      const week = weekStartOf(a.week);
      const draft = await weeklyReportDraft(actor, await projectId(actor, a.project), week);
      return { weekStart: week, done: draft.done, inProgress: draft.inProgress, upcoming: draft.upcoming };
    },
  }),

  defineTool({
    name: "upsert_weekly_report",
    title: "Write weekly report",
    description:
      "Creates or updates your weekly report for a project. Pass empty content to delete an existing report. Content is rich-text HTML (or plain text wrapped as a paragraph).",
    input: {
      project: ref,
      week: date.optional().describe("Any date in the week; defaults to this week"),
      content: z.string().max(100_000),
    },
    run: async (actor, a) => {
      const week = weekStartOf(a.week);
      const content = !a.content.trim()
        ? ""
        : a.content.trim().startsWith("<")
          ? a.content
          : `<p>${a.content.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`;
      const data = await upsertMyWeeklyReport(
        actor,
        await projectId(actor, a.project),
        upsertWeeklyReportInput.parse({ weekStart: week, content }),
      );
      return {
        weekStart: data.weekStart,
        weekEnd: data.weekEnd,
        reports: data.reports.map((r) => ({
          id: r.id,
          user: person(r.user),
          content: r.content,
          isMine: r.isMine,
          updatedAt: r.updatedAt,
        })),
      };
    },
  }),
];
