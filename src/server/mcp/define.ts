import "server-only";
import { z } from "zod";
import type { Actor } from "../auth";
import { validateImportDate } from "../task-excel-utils";

export const MCP_TOOLSETS = [
  "core",
  "tasks",
  "follow_ups",
  "docs",
  "projects",
  "reports",
  "proposals",
  "admin",
] as const;

export type McpToolset = (typeof MCP_TOOLSETS)[number];

const TOOLSET_SET = new Set<string>(MCP_TOOLSETS);

/**
 * Parses a comma-separated toolsets filter (`?toolsets=`, `X-EngDeck-Toolsets`, or `ENGDECK_MCP_TOOLSETS`).
 * Safely ignores invalid/empty tokens; returns `undefined` when omitted, empty, `"all"`, or all toolsets match.
 */
export function parseToolsetsParam(raw?: string | null): McpToolset[] | undefined {
  if (!raw) return undefined;
  const tokens = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0 || tokens.includes("all")) return undefined;
  const selected = new Set<McpToolset>();
  for (const token of tokens) {
    if (TOOLSET_SET.has(token)) {
      selected.add(token as McpToolset);
    }
  }
  if (selected.size === 0 || selected.size === MCP_TOOLSETS.length) return undefined;
  return MCP_TOOLSETS.filter((t) => selected.has(t));
}

export type ToolDef<S extends z.ZodRawShape = z.ZodRawShape> = {
  /** snake_case, unique across all modules. */
  name: string;
  title: string;
  /** English; shown to the agent. Say what the tool returns and how ids/keys are accepted. */
  description: string;
  input: S;
  /** Logical toolset for `?toolsets=` scoping. */
  toolset?: McpToolset;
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
export const ref = z.union([z.string().min(1), z.number().int().positive().max(2_147_483_647)]);
export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
  .refine(validateImportDate, "Invalid calendar date");
