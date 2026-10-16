import "server-only";
import { z } from "zod";
import { ApiError } from "../../errors";
import {
  createHandoff,
  createHandoffInput,
  listHandoffs,
  respondHandoff,
  respondHandoffInput,
  withdrawHandoff,
} from "../../services/handoffs";
import { defineTool, ref } from "../define";
import { userId } from "../resolve";

const person = (u: { username: string; displayName: string } | null | undefined) =>
  u ? `${u.displayName} (@${u.username})` : null;

const summary = (h: Awaited<ReturnType<typeof listHandoffs>>[number]) => ({
  id: h.id,
  round: h.round,
  status: h.status,
  from: person(h.from),
  to: person(h.to),
  content: h.content,
  createdAt: h.createdAt,
  respondedAt: h.respondedAt,
  canRespond: h.canRespond,
  canWithdraw: h.canWithdraw,
});

export const handoffTools = [
  defineTool({
    name: "list_handoffs",
    title: "List task handovers",
    description: "Lists handover rounds for a task (pending, accepted, rejected, withdrawn).",
    input: { task: ref.describe("Task key or id") },
    readOnly: true,
    run: async (actor, a) => (await listHandoffs(actor, a.task)).map(summary),
  }),

  defineTool({
    name: "create_handoff",
    title: "Create handover",
    description:
      "Starts a handover of a task to another project member. Content is rich-text HTML (or plain text wrapped as a paragraph). Only one pending handover per task.",
    input: {
      task: ref,
      to: ref.describe("Recipient username or id"),
      content: z.string().min(1).max(100_000).describe("Handover notes (HTML or plain text)"),
    },
    run: async (actor, a) => {
      const toUserId = await userId(actor, a.to);
      if (toUserId == null) throw new ApiError("bad_request", "Recipient is required");
      const content = a.content.trim().startsWith("<")
        ? a.content
        : `<p>${a.content.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`;
      return (await createHandoff(actor, a.task, createHandoffInput.parse({ toUserId, content }))).map(summary);
    },
  }),

  defineTool({
    name: "respond_handoff",
    title: "Accept or reject handover",
    description: "The recipient accepts or rejects a pending handover. Accepting reassigns the task to them. Returns the updated handover list.",
    input: {
      handoffId: z.number().int().positive(),
      status: z.enum(["accepted", "rejected"]),
    },
    run: async (actor, a) =>
      (await respondHandoff(actor, a.handoffId, respondHandoffInput.parse({ status: a.status }))).map(summary),
  }),

  defineTool({
    name: "withdraw_handoff",
    title: "Withdraw handover",
    description: "The sender withdraws a pending handover.",
    input: { handoffId: z.number().int().positive() },
    destructive: true,
    run: async (actor, a) => {
      await withdrawHandoff(actor, a.handoffId);
      return { withdrawn: true, handoffId: a.handoffId };
    },
  }),
];
