import { z } from "zod";
import { requireActor } from "@/server/auth";
import { intParam, noContent, parseBody, route } from "@/server/http";
import { resetPassword } from "@/server/services/users";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  const { password } = await parseBody(req, z.object({ password: z.string().min(6).max(128) }));
  await resetPassword(actor, intParam(id), password);
  return noContent();
});
