import { requireActor } from "@/server/auth";
import { intParam, ok, parseBody, route } from "@/server/http";
import {
  getProposal,
  reviewProposal,
  reviewProposalInput,
  withdrawProposal,
} from "@/server/services/proposals";
import { z } from "zod";

const patchProposalBody = z.union([
  z.object({ action: z.literal("withdraw") }),
  reviewProposalInput,
]);

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await getProposal(actor, intParam(id)));
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  const body = await parseBody(req, patchProposalBody);
  if ("action" in body && body.action === "withdraw") {
    return ok(await withdrawProposal(actor, intParam(id)));
  }
  return ok(await reviewProposal(actor, intParam(id), body as z.infer<typeof reviewProposalInput>));
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await withdrawProposal(actor, intParam(id)));
});
