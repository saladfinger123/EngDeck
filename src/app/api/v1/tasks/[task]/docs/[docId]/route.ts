import { requireActor } from "@/server/auth";
import { intParam, noContent, route } from "@/server/http";
import { unlinkTaskDoc } from "@/server/services/task-docs";

export const DELETE = route<{ task: string; docId: string }>(async (_req, { task, docId }) => {
  const actor = await requireActor();
  await unlinkTaskDoc(actor, task, intParam(docId, "docId"));
  return noContent();
});
