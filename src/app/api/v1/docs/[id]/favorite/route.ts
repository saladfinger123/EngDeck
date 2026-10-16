import { requireActor } from "@/server/auth";
import { intParam, ok, route } from "@/server/http";
import { setDocFlag } from "@/server/services/docs";

type P = { id: string };

export const PUT = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await setDocFlag(actor, intParam(id), "favorite", true));
});

export const DELETE = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await setDocFlag(actor, intParam(id), "favorite", false));
});
