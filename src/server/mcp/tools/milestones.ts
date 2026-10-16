import "server-only";
import { z } from "zod";
import {
  createMilestone,
  deleteMilestone,
  getMilestone,
  listMilestones,
  milestoneInput,
  updateMilestone,
  updateMilestoneInput,
} from "../../services/milestones";
import { date, defineTool, ref } from "../define";
import { projectId } from "../resolve";

const summary = (m: Awaited<ReturnType<typeof listMilestones>>[number]) => ({
  id: m.id,
  name: m.name,
  description: m.description,
  status: m.status,
  startDate: m.startDate,
  dueDate: m.dueDate,
  total: m.total,
  done: m.done,
  isOverdue: m.isOverdue,
});

export const milestoneTools = [
  defineTool({
    name: "list_milestones",
    title: "List project milestones",
    description: "Lists milestones in a project with task totals, done count and overdue flag.",
    input: { project: ref.describe("Project key or id") },
    readOnly: true,
    run: async (actor, a) => (await listMilestones(actor, await projectId(actor, a.project))).map(summary),
  }),

  defineTool({
    name: "get_milestone",
    title: "Get milestone",
    description: "Returns one milestone by id.",
    input: { milestoneId: z.number().int().positive() },
    readOnly: true,
    run: async (actor, a) => summary(await getMilestone(actor, a.milestoneId)),
  }),

  defineTool({
    name: "create_milestone",
    title: "Create milestone",
    description: "Creates a milestone in a project. Requires project edit access.",
    input: {
      project: ref,
      name: z.string().min(1).max(200),
      description: z.string().max(5000).nullable().optional(),
      startDate: date.nullable().optional(),
      dueDate: date.nullable().optional(),
      status: z.enum(["open", "closed"]).optional(),
    },
    run: async (actor, a) => {
      const id = await projectId(actor, a.project);
      const { project: _p, ...rest } = a;
      void _p;
      return summary(await createMilestone(actor, id, milestoneInput.parse(rest)));
    },
  }),

  defineTool({
    name: "update_milestone",
    title: "Update milestone",
    description: "Updates a milestone's name, dates or status (open/closed to reopen/close).",
    input: {
      milestoneId: z.number().int().positive(),
      name: z.string().min(1).max(200).optional(),
      description: z.string().max(5000).nullable().optional(),
      startDate: date.nullable().optional(),
      dueDate: date.nullable().optional(),
      status: z.enum(["open", "closed"]).optional(),
    },
    run: async (actor, a) => {
      const { milestoneId, ...rest } = a;
      return summary(await updateMilestone(actor, milestoneId, updateMilestoneInput.parse(rest)));
    },
  }),

  defineTool({
    name: "delete_milestone",
    title: "Delete milestone",
    description: "Deletes a milestone. Tasks keep their other fields; the milestone link is cleared.",
    input: { milestoneId: z.number().int().positive() },
    destructive: true,
    run: async (actor, a) => {
      await deleteMilestone(actor, a.milestoneId);
      return { deleted: true, milestoneId: a.milestoneId };
    },
  }),
];
