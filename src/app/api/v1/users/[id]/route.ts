import { isAdmin, requireActor } from "@/server/auth";
import { notFound } from "@/server/errors";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import { deleteUser, getUser, updateUser, updateUserInput } from "@/server/services/users";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  const user = await getUser(intParam(id));
  if (!user.isActive && !isAdmin(actor)) throw notFound("User");
  return ok(user);
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateUser(actor, intParam(id), await parseBody(req, updateUserInput)));
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteUser(actor, intParam(id));
  return noContent();
});
