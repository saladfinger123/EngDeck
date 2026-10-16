import { requireActor } from "@/server/auth";
import { created, ok, parseBody, parseQuery, route } from "@/server/http";
import { createUser, createUserInput, listUsers, listUsersQuery } from "@/server/services/users";

export const GET = route(async (req) => {
  const actor = await requireActor();
  return ok(await listUsers(actor, parseQuery(req, listUsersQuery)));
});

export const POST = route(async (req) => {
  const actor = await requireActor();
  return created(await createUser(actor, await parseBody(req, createUserInput)));
});
