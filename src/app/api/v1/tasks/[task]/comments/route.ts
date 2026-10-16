import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { commentInput, createComment, listComments } from "@/server/services/comments";

type P = { task: string };

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await listComments(actor, task));
});

export const POST = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  return created(await createComment(actor, task, await parseBody(req, commentInput)));
});
