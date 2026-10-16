import { z } from "zod";
import { requireActor } from "@/server/auth";
import { ok, parseQuery, route } from "@/server/http";
import { docSpaces, listDocTree } from "@/server/services/docs";

const query = z.object({ projectId: z.coerce.number().int().positive().optional() });

export const GET = route(async (req) => {
  const actor = await requireActor();
  const { projectId } = parseQuery(req, query);
  const [nodes, spaces] = await Promise.all([listDocTree(actor, { projectId }), docSpaces(actor)]);
  return ok({ nodes, spaces });
});
