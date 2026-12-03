import { requireActor } from "@/server/auth";
import { intParam, noContent, ok, parseBody, route } from "@/server/http";
import {
  deleteTaskTemplate,
  getTaskTemplate,
  updateTaskTemplate,
  updateTaskTemplateInput,
} from "@/server/services/task-templates";

type P = { id: string };

export const GET = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  return ok(await getTaskTemplate(actor, intParam(id)));
});

export const PATCH = route<P>(async (req, { id }) => {
  const actor = await requireActor();
  return ok(await updateTaskTemplate(actor, intParam(id), await parseBody(req, updateTaskTemplateInput)));
});

export const DELETE = route<P>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteTaskTemplate(actor, intParam(id));
  return noContent();
});
