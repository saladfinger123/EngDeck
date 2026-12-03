import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import {
  reviewProposalBatch,
  reviewProposalBatchInput,
  submitProposalBatch,
  submitProposalBatchInput,
} from "@/server/services/proposals";

export const POST = route(async (req) => {
  const actor = await requireActor();
  const res = await submitProposalBatch(actor, await parseBody(req, submitProposalBatchInput));
  return res.dryRun ? ok(res) : created(res);
});

export const PATCH = route(async (req) => {
  const actor = await requireActor();
  return ok(await reviewProposalBatch(actor, await parseBody(req, reviewProposalBatchInput)));
});
