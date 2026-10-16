import { requireActor } from "@/server/auth";
import { intParam, noContent, route } from "@/server/http";
import { revokeApiKey } from "@/server/services/api-keys";

/** Revokes the key; revoked keys stay listed for auditing. */
export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  await revokeApiKey(actor, intParam(id));
  return noContent();
});
