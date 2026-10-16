import "server-only";
import { z } from "zod";
import { ApiError } from "../../errors";
import { getTask } from "../../services/tasks";
import {
  createLabel,
  deleteLabel,
  labelInput,
  labelsForTasks,
  listLabels,
  setTaskLabels,
  updateLabel,
  updateLabelInput,
} from "../../services/labels";
import { defineTool, ref } from "../define";
import { projectId } from "../resolve";

const summary = (l: { id: number; name: string; color: string; projectId: number | null; usage?: number }) => ({
  id: l.id,
  name: l.name,
  color: l.color,
  projectId: l.projectId,
  scope: l.projectId == null ? "global" : "project",
  usage: l.usage,
});

export const labelTools = [
  defineTool({
    name: "list_labels",
    title: "List labels",
    description:
      "Lists labels available in a project (project-specific plus global). Pass onlyGlobal=true to list global labels only (admin).",
    input: {
      project: ref.optional().describe("Project key or id; omit with onlyGlobal for global labels"),
      onlyGlobal: z.boolean().default(false),
    },
    readOnly: true,
    run: async (actor, a) => {
      const pid = a.onlyGlobal ? null : a.project !== undefined ? await projectId(actor, a.project) : null;
      if (!a.onlyGlobal && a.project === undefined) {
        throw new ApiError("bad_request", "Provide `project` or set onlyGlobal=true");
      }
      return (await listLabels(actor, pid)).map(summary);
    },
  }),

  defineTool({
    name: "create_label",
    title: "Create label",
    description: "Creates a project label, or a global label when global=true (admin only).",
    input: {
      project: ref.optional().describe("Project key or id; omit when global=true"),
      global: z.boolean().default(false),
      name: z.string().min(1).max(60),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).describe("Hex color like #6366f1"),
    },
    run: async (actor, a) => {
      if (!a.global && a.project === undefined) throw new ApiError("bad_request", "Provide `project` or set global=true");
      const pid = a.global ? null : await projectId(actor, a.project!);
      return summary(await createLabel(actor, pid, labelInput.parse({ name: a.name, color: a.color })));
    },
  }),

  defineTool({
    name: "update_label",
    title: "Update label",
    description: "Renames a label or changes its color.",
    input: {
      labelId: z.number().int().positive(),
      name: z.string().min(1).max(60).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    },
    run: async (actor, a) => {
      const { labelId, ...rest } = a;
      return summary(await updateLabel(actor, labelId, updateLabelInput.parse(rest)));
    },
  }),

  defineTool({
    name: "delete_label",
    title: "Delete label",
    description: "Deletes a label and removes it from all tasks.",
    input: { labelId: z.number().int().positive() },
    destructive: true,
    run: async (actor, a) => {
      await deleteLabel(actor, a.labelId);
      return { deleted: true, labelId: a.labelId };
    },
  }),

  defineTool({
    name: "get_task_labels",
    title: "Get task labels",
    description: "Returns the labels currently on a task.",
    input: { task: ref.describe("Task key or id") },
    readOnly: true,
    run: async (actor, a) => {
      const task = await getTask(actor, a.task);
      const map = await labelsForTasks([task.id]);
      return (map.get(task.id) ?? []).map((l) => ({ id: l.id, name: l.name, color: l.color, projectId: l.projectId }));
    },
  }),

  defineTool({
    name: "set_task_labels",
    title: "Set task labels",
    description: "Replaces the labels on a task with the given label ids (project or global labels visible in that project).",
    input: {
      task: ref,
      labelIds: z.array(z.number().int().positive()).max(50),
    },
    run: async (actor, a) => {
      const labels = await setTaskLabels(actor, a.task, a.labelIds);
      return labels.map((l) => ({ id: l.id, name: l.name, color: l.color, projectId: l.projectId }));
    },
  }),
];
