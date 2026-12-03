import "server-only";
import { z } from "zod";
import { listTaskClosures } from "../../services/closures";
import {
  addTaskFollowUp,
  batchAddFollowUps,
  batchFollowUpsInput,
  followUpInput,
  listTaskFollowUps,
} from "../../services/follow-ups";
import { sourceRefInput } from "../../services/tasks";
import { date, defineTool, ref } from "../define";

export const followUpTools = [
  defineTool({
    name: "list_task_follow_ups",
    title: "List task follow-ups",
    description: "Returns the progress and follow-up history (including sourceRef) for a task, newest first.",
    input: { task: ref.describe("Task key like PJ-12, or id") },
    readOnly: true,
    run: async (actor, a) => listTaskFollowUps(actor, a.task),
  }),

  defineTool({
    name: "add_task_follow_up",
    title: "Add task follow-up",
    description:
      "Records progress on a task and may update its next action, waiting party, or next follow-up date. Supports idempotencyKey (deduplicated per task) and structured sourceRef.",
    input: {
      task: ref.describe("Task key like PJ-12, or id"),
      summary: followUpInput.shape.summary,
      detail: followUpInput.shape.detail,
      nextAction: followUpInput.shape.nextAction,
      waitingOn: followUpInput.shape.waitingOn,
      nextFollowUpDate: date.nullable().optional(),
      idempotencyKey: z.string().trim().min(1).max(128).nullable().optional().describe("Optional client idempotency key (scoped per task)"),
      sourceRef: sourceRefInput.nullable().optional().describe("Traceability source metadata: { kind, subject?, sender?, date?, ref?, url? }"),
    },
    run: async (actor, a) => {
      const input = followUpInput.parse({
        summary: a.summary,
        detail: a.detail,
        nextAction: a.nextAction,
        waitingOn: a.waitingOn,
        nextFollowUpDate: a.nextFollowUpDate,
        idempotencyKey: a.idempotencyKey,
        sourceRef: a.sourceRef,
      });
      return addTaskFollowUp(actor, a.task, input);
    },
  }),

  defineTool({
    name: "batch_add_follow_ups",
    title: "Batch add task follow-ups",
    description:
      "Adds 1..50 follow-up entries across tasks in one transaction, supporting per-item idempotencyKey and sourceRef. Returns created/deduplicated counts and items.",
    input: {
      items: batchFollowUpsInput.shape.items.describe(
        "1..50 follow-up objects: { task, summary, detail, nextAction?, waitingOn?, nextFollowUpDate?, idempotencyKey?, sourceRef? }",
      ),
    },
    run: async (actor, a) => batchAddFollowUps(actor, batchFollowUpsInput.parse({ items: a.items })),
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
