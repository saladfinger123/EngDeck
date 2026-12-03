import "server-only";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ErrorCode, McpError, type CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z, ZodError } from "zod";
import { isMcpToolAllowed, isProjectScopedKey, type ApiKeyScope } from "../api-key-scope";
import type { Actor } from "../auth";
import { ApiError, mapDbError } from "../errors";
import { getDoc, getProjectContext } from "../services/docs";
import { getTask } from "../services/tasks";
import { MCP_TOOLSETS, parseToolsetsParam, type McpToolset, type ToolDef } from "./define";
import { allTools } from "./tools";

export { MCP_TOOLSETS, parseToolsetsParam, type McpToolset };

export const INSTRUCTIONS = `EngDeck is an engineering project delivery and knowledge base workspace. You act as the user who owns this API key, with exactly their permissions (API key modes remain read_only / standard / full, optionally scoped by allowedProjectIds).
- Tasks are identified by keys like PJ-12 (project key + number); projects by keys like PJ.
- People are referenced by username (or "me"); statuses, types and priorities by the keys returned from list_task_options; engineering discipline codes by list_disciplines; external parties by id from list_external_parties (pass externalPartyId on create_task/update_task; returned in get_task).
- Dates are YYYY-MM-DD (timestamps are ISO 8601). Every change you make is recorded in the change log and marked as made via agent.
- Toolset scoping, prompts & resources: this server exposes 110 tools across 8 toolsets (core, tasks, follow_ups, docs, projects, reports, proposals, admin). Clients may scope tools via ?toolsets=core,tasks, X-EngDeck-Toolsets, or ENGDECK_MCP_TOOLSETS / --toolsets in mcp-bridge/engdeck-mcp.mjs (omitting toolsets exposes all permitted tools). Native MCP Prompts available: daily_standup_brief, ingest_meeting_mom, draft_external_chase, kb_semantic_audit, weekly_report_compile. Read-only MCP Resources available (enforcing actor & allowedProjectIds): engdeck://projects/{key}/context, engdeck://tasks/{key}, engdeck://docs/{id}.
- Discovery & context: start with get_dashboard, global_search (across tasks, follow-ups, projects, and docs), or get_project_context (supports include: ["docs","openTasks","milestones","members","customFields"] or "all", plus maxChars budget). Check notifications with list_notifications / mark_notifications_read, project workload with get_project_workload, and archive/restore via archive_project / restore_project.
- Weekly rollup, workflow gates & WBS templates: projects configure weekStartDay (1=Monday, 0=Sunday) and workflowRules (requireReviewerOnReview, requireEvidenceOnReview, requiredCustomFieldsByType). Use project_weekly_rollup (or REST GET /api/v1/projects/[project]/weekly-reports/rollup?week=...&format=xlsx) for project-level weekly aggregation. Use list_task_templates and apply_task_template to instantiate standardized WBS task trees. Tasks include dependencyRisk when predecessor schedules threaten start/due dates.
- Webhooks & notification preferences: outbound webhooks support formats generic_json, wecom_markdown, and feishu_card across task, handoff, doc, and proposal events; users manage per-type notificationPrefs (disabledTypes) via PATCH /api/v1/me.
- AI Proposal workflow (human-in-the-loop Inbox review): when changes should be reviewed by a human before applying, call submit_proposal_batch (1..50 items across create_task, update_task, add_follow_up, create_doc, update_doc, append_doc). Earlier items may declare tempId (e.g. "$t1") referenced via $tempId in later targetRef or payload.parent/parentId/supersededByDocId; pass dryRun=true to preview diffs without writing. Track or withdraw queued items via list_proposals, get_proposal, and withdraw_proposal.
- External parties & waiting SLA: manage external stakeholders via list_external_parties / upsert_external_party, attach externalPartyId on tasks (auto-filling waitingOn when omitted), and generate SLA-grouped ZH/EN Markdown chase lists via get_external_chase_list (driven by project waitingWarnDays and waitingEscalateDays).
- Respect document aiPolicy & KB lifecycle: read_only docs cannot be modified; append_only docs (e.g. MOMs, archive/maintenance logs) must use append_doc instead of update_doc. Pass expectedUpdatedAt when updating docs; inspect/roll back revisions with get_doc_revision / restore_doc_revision; browse org templates via list_docs(scope="org"); export Markdown with YAML frontmatter via export_doc_markdown; inspect/restore soft-deleted docs via list_deleted_docs / restore_doc.
- Knowledge base Wiki workflow: use get_doc to inspect backlinks (incoming /docs/<id> references); use distill_task_to_doc to distill a task's description, follow-ups, and closures into a linked doc; run lint_project_docs to inspect deterministic KB health and follow project 《知识库巡检规则》 (read_only) when present, never silently overwriting effective baselines.
- Hierarchy, Excel round-trip & batch operations: create_task(parent) and update_task(parent) link subtasks (max depth 3, same project); search_tasks supports discipline, level (top/sub), and parent filters. Use bulk_update_tasks (up to 50 tasks) and batch_add_follow_ups (up to 50 items) for direct batch updates. REST Excel round-trip (/api/v1/tasks/export and /api/v1/tasks/import) supports KEY-N upsert, Discipline, New Follow-Up, and [CF:<key>] custom-field columns.
- Idempotency, concurrency & traceability: create_task, add_task_follow_up, and create_doc accept idempotencyKey for safe retries without duplicates; update_task accepts expectedUpdatedAt for optimistic concurrency (409 conflict on stale write); create_task, update_task, and add_task_follow_up accept structured sourceRef ({ kind, subject, sender, date, ref, url }) and discipline.
- AI task authoring: write concise titles (<= 45 chars, e.g. "【Object】Action (Ref)"). Task descriptions and docs both support unified rich-text <table> markup: pass clean HTML starting with < (<p>, <h3>, <ul>, <ol>, <li>, <strong>, <code>, <blockquote>, <a>, <table>; no inline styles) with descriptionFormat="html" (default), or pass Markdown (including GFM tables) with descriptionFormat="markdown". Fill nextAction, waitingOn, completionCriteria, and discipline without bot process noise, and distill long timelines to linked project docs.`;

const filteredToolsCache = new Map<string, readonly ToolDef[]>();

/**
 * Returns cached MCP tools permitted for the actor's admin flag, API key scope, and optional toolsets filter,
 * avoiding re-filtering all tools on every stateless HTTP /api/mcp call.
 */
export function getFilteredMcpTools(
  isUserAdmin: boolean,
  scope?: ApiKeyScope,
  toolsets?: readonly McpToolset[],
): readonly ToolDef[] {
  const effectiveAdmin = isUserAdmin && (!scope || (scope.mode === "full" && !isProjectScopedKey(scope)));
  const mode = scope?.mode ?? "full";
  const normalizedToolsets = toolsets === undefined ? undefined : Array.from(new Set(toolsets)).sort();
  const sortedToolsetsKey = normalizedToolsets === undefined ? "*" : normalizedToolsets.join(",");
  const cacheKey = `${mode}:${effectiveAdmin ? "1" : "0"}:${sortedToolsetsKey}`;
  let cached = filteredToolsCache.get(cacheKey);
  if (!cached) {
    const toolsetSet = normalizedToolsets ? new Set<McpToolset>(normalizedToolsets) : null;
    cached = allTools.filter(
      (tool) =>
        isMcpToolAllowed(tool, isUserAdmin, scope) &&
        (!toolsetSet || (tool.toolset !== undefined && toolsetSet.has(tool.toolset))),
    );
    filteredToolsCache.set(cacheKey, cached);
  }
  return cached;
}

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

function toMcpResourceError(err: unknown): McpError {
  if (err instanceof McpError) return err;
  if (err instanceof ApiError) {
    const code = err.code === "not_found" ? -32002 : ErrorCode.InvalidParams;
    return new McpError(code, `${err.code}: ${err.message}`);
  }
  const dbErr = mapDbError(err);
  if (dbErr) {
    return new McpError(ErrorCode.InvalidParams, `${dbErr.code}: ${dbErr.message}`);
  }
  console.error("[mcp] resource failed", err);
  return new McpError(ErrorCode.InternalError, "internal: Unexpected server error");
}

function firstVar(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return decodeURIComponent(String(raw ?? "")).trim();
}

const isoDatePromptArg = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

function registerEngDeckPrompts(server: McpServer) {
  server.registerPrompt(
    "daily_standup_brief",
    {
      title: "Daily standup brief",
      description:
        "Generates a daily engineering standup brief covering due/overdue follow-ups, external waiting SLA escalations, pending reviews, and dependency delay risks.",
      argsSchema: {
        project: z.string().min(1).optional().describe("Optional project key or id to focus on"),
        discipline: z.string().min(1).optional().describe("Optional discipline code from list_disciplines"),
      },
    },
    async (args) => {
      const scopeNote = [
        args.project ? `project=${args.project}` : "all visible projects",
        args.discipline ? `discipline=${args.discipline}` : null,
      ]
        .filter(Boolean)
        .join(", ");
      return {
        description: `Daily standup brief (${scopeNote})`,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Prepare a concise EngDeck daily standup brief (${scopeNote}).`,
                "Follow these steps:",
                "1. Call `whoami` and `get_dashboard` to inspect open queues (`followUpQueue`, `waitingQueue`, `reviewQueue`).",
                args.project
                  ? `2. Call \`search_tasks\` for project \`${args.project}\`${args.discipline ? ` and discipline \`${args.discipline}\`` : ""} with \`state: "open"\`, checking \`followUp: "due"\`, \`due: "overdue"\`, and \`waiting: "true"\` (inspect \`dependencyRisk\` on returned tasks).`
                  : `2. Call \`search_tasks\` (${args.discipline ? `discipline: \`${args.discipline}\`, ` : ""}\`state: "open"\`, \`followUp: "due"\`) and \`search_tasks\` (\`waiting: "true"\`) to inspect due follow-ups, waiting items, and any \`dependencyRisk.atRisk\` alerts.`,
                `3. Call \`get_external_chase_list\`${args.project ? ` (project: \`${args.project}\`, minWaitingDays: 1)` : " (minWaitingDays: 1)"} and \`list_notifications(unread: true)\`.`,
                "4. Summarize in structured Markdown with sections: **1. Overdue & Today's Follow-Ups**, **2. External Waiting & SLA Escalations**, **3. Dependency Delay Risks & Review Queue**, and **4. Top 3 Concrete Next Actions** (always citing `KEY-N`).",
              ].join("\n"),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "ingest_meeting_mom",
    {
      title: "Ingest meeting MOM",
      description:
        "Extracts action items, WBS tasks, follow-ups, and an append-only MOM doc from meeting minutes, defaulting to AI Proposal Inbox review.",
      argsSchema: {
        project: z.string().min(1).describe("Project key or id"),
        meetingDate: isoDatePromptArg.describe("Meeting date (YYYY-MM-DD)"),
        useProposals: z
          .enum(["true", "false"])
          .optional()
          .describe("Stage changes via submit_proposal_batch for Inbox approval (default true)"),
      },
    },
    async (args) => {
      const useProposals = args.useProposals !== "false";
      return {
        description: `Ingest meeting MOM for ${args.project} (${args.meetingDate})`,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Ingest the meeting minutes for project \`${args.project}\` dated \`${args.meetingDate}\` into EngDeck.`,
                "Follow these steps:",
                `1. Read \`engdeck://projects/${args.project}/context\` (or call \`get_project_context\`) plus \`list_task_options\`, \`list_disciplines\`, and \`list_external_parties(project: "${args.project}")\`.`,
                `2. Search existing tasks via \`search_tasks(project: "${args.project}")\` to avoid duplicates and identify parent WBS tasks (\`KEY-N\`).`,
                "3. Locate the project's MOM/log document (`append_only` or MOM folder via `list_doc_tree`); never overwrite `read_only` or `effective` baselines.",
                `4. Structure every task with concise title (\`<= 45\` chars, \`【Object】Action (Ref)\`), \`discipline\`, \`sourceRef\` (\`kind: "meeting"\`, \`date: "${args.meetingDate}"\`), \`nextAction\`, \`waitingOn\`/\`externalPartyId\`, and clean HTML or Markdown \`<table>\` markup without inline styles.`,
                useProposals
                  ? "5. Call `submit_proposal_batch` (`dryRun: true` first to verify `$tempId` links and diffs, then `dryRun: false`) to stage new tasks, follow-ups, and MOM doc updates for human review in `/inbox`."
                  : "5. Apply changes directly via `create_task` / `update_task` / `add_task_follow_up` (with `idempotencyKey` and `expectedUpdatedAt`) and `append_doc` / `create_doc`.",
              ].join("\n"),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "draft_external_chase",
    {
      title: "Draft external chase",
      description:
        "Generates a polite, actionable external stakeholder chase email/message grouped by SLA severity from live EngDeck waiting tasks.",
      argsSchema: {
        project: z.string().min(1).describe("Project key or id"),
        externalParty: z.string().min(1).optional().describe("Optional external party id, short code, or name"),
        lang: z.enum(["zh-CN", "en"]).optional().describe("Output language: zh-CN or en (default zh-CN)"),
      },
    },
    async (args) => {
      const lang = args.lang ?? "zh-CN";
      const partyArg = args.externalParty ? `, externalParty: "${args.externalParty}"` : "";
      return {
        description: `Draft external chase (${args.project}, ${lang})`,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Draft an external stakeholder chase list and ready-to-send follow-up message for project \`${args.project}\` in \`${lang}\`.`,
                "Follow these steps:",
                `1. Call \`get_external_chase_list(project: "${args.project}", locale: "${lang}"${partyArg})\` and \`list_external_parties(project: "${args.project}")\`.`,
                "2. For any `escalate` or `warn` tasks, inspect `get_task` or `list_task_follow_ups` to verify the exact latest email subject (`sourceRef.subject`), reference number, and requested deliverable.",
                `3. Output in \`${lang}\`: (a) an SLA-sorted summary table (escalate first, then warn/normal) with \`KEY-N\`, waiting days, and contact person; (b) a copy-ready message addressed to the external party listing concrete requested replies and target dates.`,
              ].join("\n"),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "kb_semantic_audit",
    {
      title: "KB semantic audit",
      description:
        "Audits a project knowledge base for structural lint issues, stale drafts, superseded references, and rule compliance without overwriting effective baselines.",
      argsSchema: {
        project: z.string().min(1).describe("Project key or id"),
      },
    },
    async (args) => ({
      description: `KB semantic audit for ${args.project}`,
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Run a knowledge base structural and semantic audit for project \`${args.project}\`.`,
              "Follow these steps:",
              `1. Call \`lint_project_docs(project: "${args.project}")\` to collect deterministic issues (\`pinned_overflow\`, \`duplicate_doc_no\`, \`superseded_ref\`, \`stale_draft\`, \`missing_meta\`, \`orphan_doc\`), plus \`schemaDocId\` and \`logDocId\`.`,
              "2. If `schemaDocId` is present, call `get_doc(docId: schemaDocId)` (`《知识库巡检规则》`, `read_only`) and follow every checked rule.",
              `3. Read \`engdeck://projects/${args.project}/context\` (or \`get_project_context\`) and compare pinned/effective docs against current open tasks and recent follow-ups.`,
              "4. Report findings grouped by severity with exact `docId`, `docNo`, `backlinks`, and recommended remediation. NEVER overwrite `effective` baselines or `read_only` docs; only output the report, `append_doc` to `logDocId` if requested, or stage `draft` docs.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "weekly_report_compile",
    {
      title: "Weekly report compile",
      description:
        "Compiles a project weekly report rollup (respecting project weekStartDay) and/or personal weekly report draft.",
      argsSchema: {
        project: z.string().min(1).describe("Project key or id"),
        week: isoDatePromptArg.optional().describe("Optional YYYY-MM-DD date inside the target week"),
      },
    },
    async (args) => {
      const weekArg = args.week ? `, week: "${args.week}"` : "";
      return {
        description: `Compile weekly report for ${args.project}${args.week ? ` (${args.week})` : ""}`,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Compile the weekly engineering report for project \`${args.project}\`${args.week ? ` (week containing \`${args.week}\`)` : ""}.`,
                "Follow these steps:",
                `1. Call \`project_weekly_rollup(project: "${args.project}"${weekArg})\` to obtain project-wide metrics (respecting \`weekStartDay\`), discipline breakdown, member breakdown, risks, and Markdown summary.`,
                `2. Call \`list_weekly_reports(project: "${args.project}"${weekArg})\` and \`weekly_report_draft(project: "${args.project}"${weekArg})\` to review submitted member reports and your own done/inProgress/upcoming tasks.`,
                "3. Synthesize: (a) a clean executive summary highlighting completed milestones, key risks (overdue, waiting SLA escalations, dependency risks), and next week's priorities; and (b) if asked to submit your personal report, prepare HTML for `upsert_weekly_report` after user confirmation.",
              ].join("\n"),
            },
          },
        ],
      };
    },
  );
}

function registerEngDeckResources(server: McpServer, actor: Actor) {
  server.registerResource(
    "project-context",
    new ResourceTemplate("engdeck://projects/{key}/context", { list: undefined }),
    {
      title: "Project Engineering Context",
      description:
        "Read-only full project context (metadata, pinned/active docs, open tasks, milestones, members, custom fields), enforced by actor & API key project scope.",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      try {
        const key = firstVar(variables.key);
        if (!key) throw new McpError(ErrorCode.InvalidParams, "bad_request: Project key is required");
        const data = await getProjectContext(actor, key, { include: "all" });
        return {
          contents: [{ uri: uri.toString(), mimeType: "application/json", text: JSON.stringify(data, null, 2) }],
        };
      } catch (err) {
        throw toMcpResourceError(err);
      }
    },
  );

  server.registerResource(
    "task-detail",
    new ResourceTemplate("engdeck://tasks/{key}", { list: undefined }),
    {
      title: "Task Detail",
      description:
        "Read-only task details (including discipline, sourceRef, dependencyRisk, subtasks, externalParty, customFields), enforced by actor & API key project scope.",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      try {
        const key = firstVar(variables.key);
        if (!key) throw new McpError(ErrorCode.InvalidParams, "bad_request: Task key is required");
        const data = await getTask(actor, key);
        return {
          contents: [{ uri: uri.toString(), mimeType: "application/json", text: JSON.stringify(data, null, 2) }],
        };
      } catch (err) {
        throw toMcpResourceError(err);
      }
    },
  );

  server.registerResource(
    "doc-detail",
    new ResourceTemplate("engdeck://docs/{id}", { list: undefined }),
    {
      title: "Knowledge Base Document",
      description:
        "Read-only knowledge base document with metadata, content, path, children, and backlinks, enforced by actor & API key project scope.",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      try {
        const rawId = firstVar(variables.id);
        if (!/^\d+$/.test(rawId)) {
          throw new McpError(ErrorCode.InvalidParams, `bad_request: Invalid document id "${rawId}"`);
        }
        const docId = Number(rawId);
        if (!Number.isSafeInteger(docId) || docId < 1 || docId > 2_147_483_647) {
          throw new McpError(ErrorCode.InvalidParams, `bad_request: Invalid document id "${rawId}"`);
        }
        const data = await getDoc(actor, docId);
        return {
          contents: [{ uri: uri.toString(), mimeType: "application/json", text: JSON.stringify(data, null, 2) }],
        };
      } catch (err) {
        throw toMcpResourceError(err);
      }
    },
  );
}

/** Builds a server whose tools, prompts, and resources enforce the actor's permissions and optional toolsets filter. */
export function createMcpServer(actor: Actor, opts?: { toolsets?: readonly McpToolset[] }) {
  const server = new McpServer({ name: "engdeck", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  const isUserAdmin = actor.user.role === "super_admin";
  for (const tool of getFilteredMcpTools(isUserAdmin, actor.apiKeyScope, opts?.toolsets)) {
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
  registerEngDeckPrompts(server);
  registerEngDeckResources(server, actor);
  return server;
}
