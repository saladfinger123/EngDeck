import "server-only";
import { z } from "zod";
import { DISCIPLINE_CODE_RE } from "@/lib/doc-engineering";
import { ApiError } from "../../errors";
import {
  buildExternalChaseList,
  createExternalParty,
  createExternalPartyInput,
  listExternalParties,
  updateExternalParty,
  updateExternalPartyInput,
} from "../../services/external-parties";
import {
  getProposal,
  listProposals,
  proposalItemInput,
  submitProposalBatch,
  submitProposalBatchInput,
  withdrawProposal,
  type ProposalDTO,
} from "../../services/proposals";
import { defineTool, ref } from "../define";
import { projectId, userId } from "../resolve";

function compactProposal(p: ProposalDTO) {
  return {
    id: p.id,
    batchId: p.batchId,
    batchTitle: p.batchTitle,
    seq: p.seq,
    tempId: p.tempId,
    project: p.project ? p.project.key : null,
    projectId: p.projectId,
    operation: p.operation,
    targetRef: p.targetRef,
    title: p.title,
    status: p.status,
    diffPreview: p.diffPreview,
    resultRef: p.resultRef,
    errorMessage: p.errorMessage,
    proposer: p.proposer ? `${p.proposer.displayName} (@${p.proposer.username})` : null,
    reviewedBy: p.reviewedBy ? `${p.reviewedBy.displayName} (@${p.reviewedBy.username})` : null,
    reviewedAt: p.reviewedAt,
    createdAt: p.createdAt,
  };
}

export const proposalTools = [
  defineTool({
    name: "submit_proposal_batch",
    title: "Submit AI proposal batch",
    description:
      "Stages 1..50 proposed changes (create_task, update_task, add_follow_up, create_doc, update_doc, append_doc) into the human-approval Inbox queue instead of writing directly, or previews diffs with dryRun=true. Earlier items may declare `tempId` (e.g. `$t1`) referenced by later items in `targetRef` or `payload.parent`/`parentId`/`supersededByDocId`.",
    input: {
      batchTitle: z.string().trim().min(1).max(200).optional().describe("Optional group title shown in Inbox"),
      dryRun: z.boolean().default(false).describe("When true, validates permissions, payloads, and $tempId refs and returns diff previews without persisting"),
      items: z
        .array(proposalItemInput)
        .min(1)
        .max(50)
        .describe("1..50 ordered proposal items with optional tempId ('$...'), operation, optional targetRef, optional title, and payload"),
    },
    run: async (actor, a) => {
      const parsed = submitProposalBatchInput.parse({
        batchTitle: a.batchTitle,
        dryRun: a.dryRun,
        items: a.items,
      });
      const res = await submitProposalBatch(actor, parsed);
      if (res.dryRun) {
        return {
          dryRun: true,
          batchId: null,
          batchTitle: res.batchTitle,
          count: res.items.length,
          items: res.items,
        };
      }
      return {
        dryRun: false,
        batchId: res.batchId,
        batchTitle: res.batchTitle,
        count: res.items.length,
        items: res.items.map(compactProposal),
      };
    },
  }),

  defineTool({
    name: "list_proposals",
    title: "List AI proposals",
    description: "Lists queued AI proposals with pendingCount and diff previews, filtered by project, batchId, status, or proposer.",
    input: {
      project: ref.optional().describe("Filter by project key or id"),
      batchId: z.string().trim().min(1).max(64).optional(),
      status: z.enum(["pending", "applied", "rejected", "failed", "withdrawn", "all"]).default("pending"),
      proposer: ref.optional().describe("Filter by proposer username, id, or 'me'"),
      page: z.number().int().min(1).default(1),
      pageSize: z.number().int().min(1).max(100).default(25),
    },
    readOnly: true,
    run: async (actor, a) => {
      const pid = a.project === undefined ? undefined : await projectId(actor, a.project);
      const proposerId = a.proposer === undefined ? undefined : await userId(actor, a.proposer);
      const res = await listProposals(actor, {
        projectId: pid,
        batchId: a.batchId,
        status: a.status,
        proposerId: proposerId ?? undefined,
        page: a.page,
        pageSize: a.pageSize,
      });
      return {
        total: res.total,
        pendingCount: res.pendingCount,
        page: res.page,
        pageSize: res.pageSize,
        proposals: res.items.map(compactProposal),
      };
    },
  }),

  defineTool({
    name: "get_proposal",
    title: "Get AI proposal",
    description: "Returns full details (including raw payload, diffPreview, reviewNote, and resultRef) for a single proposal by id.",
    input: { id: z.number().int().positive().describe("Proposal numeric id") },
    readOnly: true,
    run: async (actor, a) => getProposal(actor, a.id),
  }),

  defineTool({
    name: "withdraw_proposal",
    title: "Withdraw pending AI proposal",
    description: "Withdraws a pending proposal by id, or withdraws all pending proposals in a batchId. Only allowed for the proposer, project manager, or admin.",
    input: {
      id: z.number().int().positive().optional().describe("Single pending proposal id"),
      batchId: z.string().trim().min(1).max(64).optional().describe("Batch id to withdraw all pending items in that batch"),
    },
    run: async (actor, a) => {
      if (a.id === undefined && a.batchId === undefined) {
        throw new ApiError("validation_failed", "Provide either id or batchId");
      }
      if (a.id !== undefined) {
        return compactProposal(await withdrawProposal(actor, a.id));
      }
      const pending = await listProposals(actor, { batchId: a.batchId, status: "pending", pageSize: 200 });
      const withdrawn: ReturnType<typeof compactProposal>[] = [];
      for (const item of pending.items) {
        withdrawn.push(compactProposal(await withdrawProposal(actor, item.id)));
      }
      return { batchId: a.batchId, withdrawnCount: withdrawn.length, items: withdrawn };
    },
  }),

  defineTool({
    name: "list_external_parties",
    title: "List external parties",
    description: "Lists configured external parties (clients, vendors, licensors, contractors) visible to you, optionally filtered by project or search query.",
    input: {
      project: ref.optional().describe("Project key or id"),
      includeGlobal: z.boolean().default(true).describe("Include organization-wide external parties"),
      includeInactive: z.boolean().default(false),
      query: z.string().trim().max(120).optional().describe("Matches name, shortCode, company, contactName, or email"),
    },
    readOnly: true,
    run: async (actor, a) => {
      const pid = a.project === undefined ? undefined : await projectId(actor, a.project);
      return listExternalParties(actor, {
        projectId: pid,
        includeGlobal: a.includeGlobal,
        includeInactive: a.includeInactive,
        q: a.query,
      });
    },
  }),

  defineTool({
    name: "upsert_external_party",
    title: "Create or update external party",
    description:
      "Creates or updates an external party (client, vendor, contractor). Pass `id` to update directly, or pass `project` (omit/null for org-wide, admin only) + `name` / `shortCode` to upsert within that scope.",
    input: {
      id: z.number().int().positive().optional().describe("Existing external party id to update"),
      project: ref.nullable().optional().describe("Project key or id, or null/omit for org-wide external party (global admin only)"),
      name: z.string().trim().min(1).max(120).optional().describe("Display name (required when creating)"),
      shortCode: z.string().trim().max(40).nullable().optional(),
      company: z.string().trim().max(160).nullable().optional(),
      discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullable().optional().describe("Engineering discipline code from list_disciplines"),
      contactName: z.string().trim().max(120).nullable().optional(),
      email: z.string().trim().email().max(255).nullable().optional(),
      phone: z.string().trim().max(40).nullable().optional(),
      notes: z.string().trim().max(2000).nullable().optional(),
      isActive: z.boolean().optional(),
    },
    run: async (actor, a) => {
      if (a.id !== undefined) {
        const updated = await updateExternalParty(
          actor,
          a.id,
          updateExternalPartyInput.parse({
            name: a.name,
            shortCode: a.shortCode,
            company: a.company,
            discipline: a.discipline,
            contactName: a.contactName,
            email: a.email,
            phone: a.phone,
            notes: a.notes,
            isActive: a.isActive,
          }),
        );
        return { action: "updated", ...updated };
      }
      if (!a.name) {
        throw new ApiError("validation_failed", "name is required when creating an external party");
      }
      const pid =
        a.project === undefined || a.project === null || a.project === "" || a.project === "none"
          ? null
          : await projectId(actor, a.project);
      const existingList = await listExternalParties(actor, {
        projectId: pid ?? undefined,
        includeGlobal: pid === null,
        includeInactive: true,
      });
      const scLower = a.shortCode?.toLowerCase();
      const nameLower = a.name.toLowerCase();
      const matched = existingList.find(
        (p) =>
          p.projectId === pid &&
          ((scLower && p.shortCode?.toLowerCase() === scLower) || p.name.toLowerCase() === nameLower),
      );
      if (matched) {
        const updated = await updateExternalParty(
          actor,
          matched.id,
          updateExternalPartyInput.parse({
            name: a.name,
            shortCode: a.shortCode,
            company: a.company,
            discipline: a.discipline,
            contactName: a.contactName,
            email: a.email,
            phone: a.phone,
            notes: a.notes,
            isActive: a.isActive,
          }),
        );
        return { action: "updated", ...updated };
      }
      const created = await createExternalParty(
        actor,
        createExternalPartyInput.parse({
          projectId: pid,
          name: a.name,
          shortCode: a.shortCode,
          company: a.company,
          discipline: a.discipline,
          contactName: a.contactName,
          email: a.email,
          phone: a.phone,
          notes: a.notes,
          isActive: a.isActive ?? true,
        }),
      );
      return { action: "created", ...created };
    },
  }),

  defineTool({
    name: "get_external_chase_list",
    title: "Get external waiting chase list",
    description:
      "Builds a grouped external-waiting chase list with SLA levels (normal / warn / escalate based on project waitingWarnDays and waitingEscalateDays) and copyable ZH/EN Markdown tables.",
    input: {
      project: ref.optional().describe("Optional project key or id"),
      externalParty: ref.optional().describe("Filter by external party id, shortCode, name, or waitingOn text"),
      locale: z.enum(["zh-CN", "en"]).default("en").describe("Markdown output language: 'zh-CN' or 'en'"),
      minWaitingDays: z.number().int().min(0).max(3650).default(0),
    },
    readOnly: true,
    run: async (actor, a) =>
      buildExternalChaseList(actor, {
        projectRef: a.project,
        externalParty: a.externalParty,
        locale: a.locale,
        minWaitingDays: a.minWaitingDays,
      }),
  }),
];
