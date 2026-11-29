import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ZodError } from "zod";
import { isMcpToolAllowed } from "../api-key-scope";
import type { Actor } from "../auth";
import { ApiError, mapDbError } from "../errors";
import { allTools } from "./tools";

const INSTRUCTIONS = `EngDeck is an engineering project delivery and knowledge base workspace. You act as the user who owns this API key, with exactly their permissions.
- Tasks are identified by keys like PJ-12 (project key + number); projects by keys like PJ.
- People are referenced by username (or "me"); statuses, types and priorities by the keys returned from list_task_options; document and space discipline codes by list_disciplines.
- Dates are YYYY-MM-DD. Every change you make is recorded in the change log and marked as made via agent.
- Start with get_dashboard, search_tasks, or get_project_context (for engineering project background & active baselines).
- Respect document aiPolicy: read_only docs cannot be modified; append_only docs (e.g. MOMs, archive/maintenance logs) must use append_doc instead of update_doc. Pass expectedUpdatedAt when updating docs.
- Knowledge base Wiki workflow: use get_doc to inspect backlinks (incoming /docs/<id> references); run lint_project_docs to inspect deterministic KB health and follow project 《知识库巡检规则》 (read_only) when present, never silently overwriting effective baselines.
- Hierarchy: create_task(parent) and update_task(parent) link subtasks (max depth 3, same project); search_tasks supports level (top/sub) and parent filters.
- AI task authoring: write concise titles (<= 45 chars, e.g. "【Object】Action (Ref)"), structure descriptions as clean HTML starting with < (<p>, <h3>, <ul>, <li>, <strong>, <code>, <blockquote>, <a>, <table>; no raw Markdown or inline styles), fill nextAction, waitingOn, and completionCriteria without bot process noise, and archive long timelines to linked project docs.`;

function errorResult(err: unknown): CallToolResult {
  let text: string;
  if (err instanceof ApiError) text = `${err.code}: ${err.message}${err.details ? ` ${JSON.stringify(err.details)}` : ""}`;
  else if (err instanceof ZodError) text = `validation_failed: ${err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`;
  else {
    const dbErr = mapDbError(err);
    if (dbErr) {
      text = `${dbErr.code}: ${dbErr.message}`;
    } else {
      console.error("[mcp] tool failed", err);
      text = "internal: Unexpected server error";
    }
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
