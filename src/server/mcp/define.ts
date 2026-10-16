import "server-only";
import { z } from "zod";
import type { Actor } from "../auth";

export type ToolDef<S extends z.ZodRawShape = z.ZodRawShape> = {
  /** snake_case, unique across all modules. */
  name: string;
  title: string;
  /** English; shown to the agent. Say what the tool returns and how ids/keys are accepted. */
  description: string;
  input: S;
  /** Hidden from and rejected for non-admin keys. */
  adminOnly?: boolean;
  readOnly?: boolean;
  destructive?: boolean;
  run: (actor: Actor, args: z.infer<z.ZodObject<S>>) => Promise<unknown>;
};

export function defineTool<S extends z.ZodRawShape>(def: ToolDef<S>): ToolDef {
  return def as unknown as ToolDef;
}

/** Project key (`PJ`), task key (`PJ-12`), username, or numeric id. */
export const ref = z.union([z.string().min(1), z.number().int().positive()]);
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
