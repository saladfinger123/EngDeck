import { requireActor } from "@/server/auth";
import { intParam, ok, parseBody, route } from "@/server/http";
import { deleteCustomField, updateCustomField, updateCustomFieldInput } from "@/server/services/custom-fields";
import { configUpdate, deleteConfig, parseKind, updateConfig } from "@/server/services/task-config";

type P = { kind: string; id: string };

export const PATCH = route<P>(async (req, { kind, id }) => {
  const actor = await requireActor();
  if (kind === "custom-fields") return ok(await updateCustomField(actor, intParam(id), await parseBody(req, updateCustomFieldInput)));
  const k = parseKind(kind);
  return ok(await updateConfig(actor, k, intParam(id), await parseBody(req, configUpdate[k])));
});

/** `?replaceWith=<id>` moves tasks using the deleted item. */
export const DELETE = route<P>(async (req, { kind, id }) => {
  const actor = await requireActor();
  if (kind === "custom-fields") return ok(await deleteCustomField(actor, intParam(id)));
  const replace = req.nextUrl.searchParams.get("replaceWith");
  return ok(await deleteConfig(actor, parseKind(kind), intParam(id), replace ? intParam(replace, "replaceWith") : undefined));
});
