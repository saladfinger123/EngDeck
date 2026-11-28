import { NextRequest } from "next/server";
import { z } from "zod";
import { requireActor } from "@/server/auth";
import { noContent, ok, parseBody, route } from "@/server/http";
import { deleteTask, getTask, updateTask, updateTaskInput } from "@/server/services/tasks";

type P = { task: string };

const deleteStrategy = z.enum(["block", "promote", "cascade"]).default("block");

export const GET = route<P>(async (_req, { task }) => {
  const actor = await requireActor();
  return ok(await getTask(actor, task));
});

export const PATCH = route<P>(async (req, { task }) => {
  const actor = await requireActor();
  return ok(await updateTask(actor, task, await parseBody(req, updateTaskInput)));
});

export const DELETE = route<P>(async (req: NextRequest, { task }) => {
  const actor = await requireActor();
  const subtaskStrategy = deleteStrategy.parse(req.nextUrl.searchParams.get("subtaskStrategy") ?? "block");
  await deleteTask(actor, task, { subtaskStrategy });
  return noContent();
});
