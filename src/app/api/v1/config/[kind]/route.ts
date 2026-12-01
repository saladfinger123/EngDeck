import { requireActor, requireAdmin } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { createCustomField, customFieldInput, listAllCustomFields } from "@/server/services/custom-fields";
import { configInput, createConfig, listConfig, parseKind } from "@/server/services/task-config";

type P = { kind: string };

export const GET = route<P>(async (_req, { kind }) => {
  if (kind === "custom-fields") {
    await requireAdmin();
    return ok(await listAllCustomFields());
  }
  await requireActor();
  return ok(await listConfig(parseKind(kind)));
});

export const POST = route<P>(async (req, { kind }) => {
  const actor = await requireActor();
  if (kind === "custom-fields") return created(await createCustomField(actor, await parseBody(req, customFieldInput)));
  const k = parseKind(kind);
  return created(await createConfig(actor, k, await parseBody(req, configInput[k])));
});
