import { requireActor } from "@/server/auth";
import { intParam, ok, parseBody, route } from "@/server/http";
import { deleteDoc, getDoc, recordDocVisit, updateDoc, updateDocInput } from "@/server/services/docs";

type P = { id: string };

/** Reading a doc records it in the caller's "recently visited" list. */
export const GET = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  const doc = await getDoc(actor, intParam(id));
  await recordDocVisit(actor, doc.id);
  return ok(doc);
});

export const PATCH = route<P>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateDoc(actor, intParam(id), await parseBody(req, updateDocInput)));
});

export const DELETE = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await deleteDoc(actor, intParam(id)));
});
