import "server-only";
import { z } from "zod";
import { applyTaskTemplate, listTaskTemplates } from "../../services/task-templates";
import { date, defineTool, ref } from "../define";
import { projectId, userId } from "../resolve";

export const templateTools = [
  defineTool({
    name: "list_task_templates",
    title: "List WBS task templates",
    description:
      "Lists WBS task templates (including nested parent/child items and optional recurrence schedules). Filter by `project` key/id and optionally include organization-wide shared templates (`includeOrg`, default true).",
    input: {
      project: ref.optional().describe("Optional project key or id"),
      includeOrg: z.boolean().default(true).describe("Include organization-wide templates (default true)"),
    },
    readOnly: true,
    run: async (actor, a) => {
      const pid = a.project !== undefined ? await projectId(actor, a.project) : undefined;
      return listTaskTemplates(actor, { projectId: pid, includeOrg: a.includeOrg });
    },
  }),

  defineTool({
    name: "apply_task_template",
    title: "Apply WBS task template",
    description:
      "Instantiates a WBS task template (creating up to 3-level parent/child tasks with start/due date offsets) in a target project. Required `project` when applying an org-wide template; supports `baseDate` (YYYY-MM-DD), `assignee`, and `idempotencyPrefix`.",
    input: {
      templateId: z.number().int().positive().describe("Task template id from list_task_templates"),
      project: ref.optional().describe("Target project key or id (required for org-wide templates)"),
      baseDate: date.optional().describe("Base date (YYYY-MM-DD) for template offset days; defaults to today"),
      assignee: ref.nullable().optional().describe("Optional assignee username, 'me', id, or null"),
      idempotencyPrefix: z.string().trim().min(1).max(80).optional().describe("Optional prefix for idempotency keys"),
    },
    run: async (actor, a) => {
      const pid = a.project !== undefined ? await projectId(actor, a.project) : undefined;
      const aid = a.assignee !== undefined ? await userId(actor, a.assignee) : undefined;
      return applyTaskTemplate(actor, a.templateId, {
        projectId: pid,
        baseDate: a.baseDate,
        assigneeId: aid,
        idempotencyPrefix: a.idempotencyPrefix,
      });
    },
  }),
];
