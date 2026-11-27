import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ZodError } from "zod";
import { isMcpToolAllowed } from "../api-key-scope";
import type { Actor } from "../auth";
import { ApiError } from "../errors";
import { allTools } from "./tools";

const INSTRUCTIONS = `EngDeck is a project management system. You act as the user who owns this API key, with exactly their permissions.
- Tasks are identified by keys like PJ-12 (project key + number); projects by keys like PJ.
- People are referenced by username (or "me"); statuses, types and priorities by the keys returned from list_task_options.
- Dates are YYYY-MM-DD. Every change you make is recorded in the change log and marked as made via agent.
- Start with get_dashboard or search_tasks to see the user's work.`;

function errorResult(err: unknown): CallToolResult {
  let text: string;
  if (err instanceof ApiError) text = `${err.code}: ${err.message}${err.details ? ` ${JSON.stringify(err.details)}` : ""}`;
  else if (err instanceof ZodError) text = `validation_failed: ${err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`;
  else {
    console.error("[mcp] tool failed", err);
    text = "internal: Unexpected server error";
  }
  return { isError: true, content: [{ type: "text", text }] };
}

/** Builds a server whose tool list is filtered to what the actor may use. */
export function createMcpServer(actor: Actor) {
  const server = new McpServer({ name: "engdeck", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  const isUserAdmin = actor.user.role === "super_admin";
  for (const tool of allTools) {
    if (!isMcpToolAllowed(tool, isUserAdmin, actor.apiKeyScope)) continue;
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        annotations: {
          title: tool.title,
          readOnlyHint: !!tool.readOnly,
          destructiveHint: !!tool.destructive,
          openWorldHint: false,
        },
      },
      async (args: unknown): Promise<CallToolResult> => {
        try {
          const result = await tool.run(actor, args as never);
          return { content: [{ type: "text", text: JSON.stringify(result ?? { ok: true }, null, 2) }] };
        } catch (err) {
          return errorResult(err);
        }
      },
    );
  }
  return server;
}
