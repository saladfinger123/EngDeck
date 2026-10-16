import { requireActor } from "@/server/auth";
import { created, ok, parseBody, route } from "@/server/http";
import { linkDocInput, linkTaskDoc, listTaskDocs } from "@/server/services/task-docs";

type P = { task: string };

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await listTaskDocs(actor, task));
});

export const POST = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  const { docId } = await parseBody(req, linkDocInput);
  return created(await linkTaskDoc(actor, task, docId));
});
