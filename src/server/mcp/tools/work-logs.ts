import "server-only";
import { z } from "zod";
import { getTask } from "../../services/tasks";
import {
  createTaskWorkLog,
  deleteWorkLog,
  listTaskWorkLogs,
  projectWorkLogs,
  projectWorkLogsQuery,
  updateWorkLog,
  updateWorkLogInput,
  workLogInput,
} from "../../services/work-logs";
import { date, defineTool, ref } from "../define";
import { projectId, userId } from "../resolve";

const row = (w: Awaited<ReturnType<typeof listTaskWorkLogs>>["items"][number]) => ({
  id: w.id,
  hours: w.hours,
  workDate: w.workDate,
  note: w.note,
  user: w.user ? `${w.user.displayName} (@${w.user.username})` : null,
  task: w.task ? { key: w.task.key, title: w.task.title } : null,
  createdAt: w.createdAt,
});

export const workLogTools = [
  defineTool({
    name: "list_task_work_logs",
    title: "List task work logs",
    description: "Returns time entries on a task and the total hours logged.",
    input: { task: ref.describe("Task key like PJ-12, or id") },
    readOnly: true,
    run: async (actor, a) => {
      const res = await listTaskWorkLogs(actor, a.task);
      return { totalHours: res.totalHours, items: res.items.map(row) };
    },
  }),

  defineTool({
    name: "list_project_work_logs",
    title: "List project work logs",
    description: "Returns work logs for a project in a date range, optionally filtered by user, with daily / member / task breakdowns.",
    input: {
      project: ref,
      from: date.optional(),
      to: date.optional(),
      user: ref.optional().describe("Username, id, or `me`"),
    },
    readOnly: true,
    run: async (actor, a) => {
      const pid = await projectId(actor, a.project);
      const uid = a.user === undefined ? undefined : await userId(actor, a.user);
      const data = await projectWorkLogs(
        actor,
        pid,
        projectWorkLogsQuery.parse({ from: a.from, to: a.to, user: uid ?? undefined }),
      );
      return {
        items: data.items.map(row),
        summary: data.summary,
      };
    },
  }),

  defineTool({
    name: "log_work",
    title: "Log work on a task",
    description: "Adds a time entry to a task. Admins can set `user` to log for someone else.",
    input: {
      task: ref.describe("Task key or id"),
      hours: z.number().positive().max(24),
      workDate: date.describe("YYYY-MM-DD; cannot be in the future"),
      note: z.string().max(2000).nullable().optional(),
      user: ref.optional().describe("Username/id to log for (project admin only); defaults to you"),
    },
    run: async (actor, a) => {
      const task = await getTask(actor, a.task);
      const uid = a.user === undefined ? undefined : await userId(actor, a.user);
      const entry = await createTaskWorkLog(
        actor,
        task.id,
        workLogInput.parse({ hours: a.hours, workDate: a.workDate, note: a.note, taskId: task.id, userId: uid ?? undefined }),
      );
      return row(entry);
    },
  }),

  defineTool({
    name: "update_work_log",
    title: "Update work log",
    description: "Updates hours, date or note on an existing work log entry.",
    input: {
      workLogId: z.number().int().positive(),
      hours: z.number().positive().max(24).optional(),
      workDate: date.optional(),
      note: z.string().max(2000).nullable().optional(),
    },
    run: async (actor, a) => {
      const { workLogId, ...rest } = a;
      return row(await updateWorkLog(actor, workLogId, updateWorkLogInput.parse(rest)));
    },
  }),

  defineTool({
    name: "delete_work_log",
    title: "Delete work log",
    description: "Deletes a work log entry. Authors can delete their own; project admins can delete any.",
    input: { workLogId: z.number().int().positive() },
    destructive: true,
    run: async (actor, a) => {
      await deleteWorkLog(actor, a.workLogId);
      return { deleted: true, workLogId: a.workLogId };
    },
  }),
];
