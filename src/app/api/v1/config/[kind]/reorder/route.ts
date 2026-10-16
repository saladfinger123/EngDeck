import { requireActor } from "@/server/auth";
import { ok, parseBody, route } from "@/server/http";
import { reorderCustomFields } from "@/server/services/custom-fields";
import { parseKind, reorderConfig, reorderInput } from "@/server/services/task-config";

type P = { kind: string };

export const POST = route<P>(async (req, { kind }) => {
  const actor = await requireActor();
  const { ids } = await parseBody(req, reorderInput);
  if (kind === "custom-fields") return ok(await reorderCustomFields(actor, ids));
  return ok(await reorderConfig(actor, parseKind(kind), ids));
});
