import "server-only";
import { listTaskClosures } from "../../services/closures";
import { addTaskFollowUp, followUpInput, listTaskFollowUps } from "../../services/follow-ups";
import { date, defineTool, ref } from "../define";

export const followUpTools = [
  defineTool({
    name: "list_task_follow_ups",
    title: "List task follow-ups",
    description: "Returns the progress and follow-up history for a task, newest first.",
    input: { task: ref.describe("Task key like PJ-12, or id") },
    readOnly: true,
    run: async (actor, a) => listTaskFollowUps(actor, a.task),
  }),

  defineTool({
    name: "add_task_follow_up",
    title: "Add task follow-up",
    description: "Records progress on a task and may update its next action, waiting party, or next follow-up date.",
    input: {
      task: ref.describe("Task key like PJ-12, or id"),
      summary: followUpInput.shape.summary,
      detail: followUpInput.shape.detail,
      nextAction: followUpInput.shape.nextAction,
      waitingOn: followUpInput.shape.waitingOn,
      nextFollowUpDate: date.nullable().optional(),
    },
    run: async (actor, a) => {
      const input = followUpInput.parse({
        summary: a.summary,
        detail: a.detail,
        nextAction: a.nextAction,
        waitingOn: a.waitingOn,
        nextFollowUpDate: a.nextFollowUpDate,
      });
      return addTaskFollowUp(actor, a.task, input);
    },
  }),

  defineTool({
    name: "list_task_closures",
    title: "List task closures",
    description: "Returns the closure decisions and evidence recorded for a task.",
    input: { task: ref.describe("Task key like PJ-12, or id") },
    readOnly: true,
    run: async (actor, a) => listTaskClosures(actor, a.task),
  }),
];
