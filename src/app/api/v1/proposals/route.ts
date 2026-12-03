import { requireActor } from "@/server/auth";
import { created, ok, parseBody, parseQuery, route } from "@/server/http";
import {
  listProposals,
  listProposalsQuery,
  submitProposalBatch,
  submitProposalBatchInput,
} from "@/server/services/proposals";

export const GET = route(async (req) => {
  const actor = await requireActor();
  const query = parseQuery(req, listProposalsQuery);
  const result = await listProposals(actor, query);
  return ok(result.items, {
    meta: {
      total: result.total,
      pendingCount: result.pendingCount,
      page: result.page,
      pageSize: result.pageSize,
    },
  });
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  const res = await submitProposalBatch(actor, await parseBody(req, submitProposalBatchInput));
  return res.dryRun ? ok(res) : created(res);
});
