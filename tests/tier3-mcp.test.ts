import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import type { ApiKeyScope } from "../src/server/api-key-scope.ts";
import type * as DefineMod from "../src/server/mcp/define.ts";
import type * as ServerMod from "../src/server/mcp/server.ts";
import type * as ToolsMod from "../src/server/mcp/tools/index.ts";

type ResourceSpyHooks = {
  getProjectContext?: (actor: unknown, key: string | number, opts?: unknown) => Promise<unknown>;
  getTask?: (actor: unknown, key: string | number) => Promise<unknown>;
  getDoc?: (actor: unknown, id: number) => Promise<unknown>;
};

declare global {
  var __tier3McpResourceHooks: ResourceSpyHooks | undefined;
}

let defineMod: typeof DefineMod;
let serverMod: typeof ServerMod;
let toolsMod: typeof ToolsMod;

before(async () => {
  const rootUrl = pathToFileURL(process.cwd() + "/").href;
  const hook = `
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const rootDir = fileURLToPath(${JSON.stringify(rootUrl)});
const stub = (code) => "data:text/javascript," + encodeURIComponent(code);

const EMPTY = stub("export default {};");
const REACT = stub("export const cache = (fn) => fn; export default {};");
const NEXT_SERVER = stub("export function cookies() {} export function headers() {} export class NextResponse { static json(b, i) { return new Response(JSON.stringify(b), i); } }");
const NEXT_CACHE = stub("export function revalidateTag() {} export function revalidatePath() {} export function unstable_cache(fn) { return fn; }");
const DRIZZLE = stub(\`
export const eq = () => ({});
export const and = () => ({});
export const or = () => ({});
export const asc = () => ({});
export const desc = () => ({});
export const isNull = () => ({});
export const isNotNull = () => ({});
export const inArray = () => ({});
export const notInArray = () => ({});
export const ilike = () => ({});
export const ne = () => ({});
export const gt = () => ({});
export const gte = () => ({});
export const lt = () => ({});
export const lte = () => ({});
export const between = () => ({});
export const arrayContains = () => ({});
export const count = () => ({});
export function alias() { return new Proxy(function () {}, { get: () => alias(), apply: () => alias() }); }
export function sql() { return { as() { return this; } }; }
sql.raw = () => ({});
\`);
const DB = stub(\`
const customFieldType = { enumValues: ["text", "number", "date", "select", "multi_select", "user"] };
const projectMemberRole = { enumValues: ["owner", "admin", "member", "viewer"] };
const docScope = { enumValues: ["org", "department", "project"] };
const entityType = { enumValues: ["project", "task", "doc", "department"] };
export const WEBHOOK_FORMATS = ["generic_json", "wecom_markdown", "feishu_card"];
function deep() { return new Proxy(function () {}, { get: () => deep(), apply: () => deep() }); }
export const schema = new Proxy({ customFieldType, projectMemberRole, docScope, entityType }, {
  get(t, p) { return p in t ? t[p] : deep(); },
});
export const db = deep();
\`);
const AUTH = stub(\`
export const isAdmin = (actor) => actor?.user?.role === "super_admin" && (!actor?.apiKeyScope || (actor.apiKeyScope.mode === "full" && !(actor.apiKeyScope.allowedProjectIds?.length)));
export async function getActor() { return null; }
export async function requireActor() { throw new Error("not implemented"); }
export async function hashPassword() { return "hash"; }
export async function verifyPassword() { return false; }
\`);
const STORAGE = stub("export async function putObject() { return ''; } export async function getObject() { return {}; } export async function deleteObject() {}");
const DISPATCH = stub("export async function enqueueWebhookEvent() {} export async function processDueDeliveries() {}");
const EXCELJS = stub("export default { Workbook: class {} };");

const DOCS_PROXY = stub(\`
export async function getProjectContext(actor, key, opts) {
  if (globalThis.__tier3McpResourceHooks?.getProjectContext) {
    return globalThis.__tier3McpResourceHooks.getProjectContext(actor, key, opts);
  }
  return {};
}
export async function getDoc(actor, id) {
  if (globalThis.__tier3McpResourceHooks?.getDoc) {
    return globalThis.__tier3McpResourceHooks.getDoc(actor, id);
  }
  return {};
}
\`);
const TASKS_PROXY = stub(\`
export async function getTask(actor, key) {
  if (globalThis.__tier3McpResourceHooks?.getTask) {
    return globalThis.__tier3McpResourceHooks.getTask(actor, key);
  }
  return {};
}
\`);

function resolveTsFile(absBase) {
  for (const cand of [absBase, absBase + ".ts", absBase + ".tsx", path.join(absBase, "index.ts")]) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return pathToFileURL(cand).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") return { url: EMPTY, shortCircuit: true };
  if (specifier === "react") return { url: REACT, shortCircuit: true };
  if (specifier === "exceljs") return { url: EXCELJS, shortCircuit: true };
  if (specifier === "next/server" || specifier === "next/headers") return { url: NEXT_SERVER, shortCircuit: true };
  if (specifier === "next/cache") return { url: NEXT_CACHE, shortCircuit: true };
  if (specifier === "drizzle-orm" || specifier === "drizzle-orm/pg-core") return { url: DRIZZLE, shortCircuit: true };
  if (specifier === "@/db" || specifier === "@/db/schema") return { url: DB, shortCircuit: true };
  if (specifier === "@/server/auth" || (context.parentURL?.includes("/src/server/") && specifier.endsWith("/auth"))) {
    return { url: AUTH, shortCircuit: true };
  }
  if (context.parentURL?.includes("/src/server/") && specifier.endsWith("/storage")) {
    return { url: STORAGE, shortCircuit: true };
  }
  if (context.parentURL?.includes("/src/server/") && (specifier.endsWith("/webhooks/dispatch") || (context.parentURL?.includes("/src/server/webhooks/") && specifier.endsWith("/dispatch")))) {
    return { url: DISPATCH, shortCircuit: true };
  }
  if (context.parentURL?.endsWith("/src/server/mcp/server.ts") && specifier === "../services/docs") {
    return { url: DOCS_PROXY, shortCircuit: true };
  }
  if (context.parentURL?.endsWith("/src/server/mcp/server.ts") && specifier === "../services/tasks") {
    return { url: TASKS_PROXY, shortCircuit: true };
  }
  if (specifier.startsWith("@/")) {
    const resolved = resolveTsFile(path.join(rootDir, "src", specifier.slice(2)));
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith(pathToFileURL(rootDir).href)) {
    const parentPath = fileURLToPath(context.parentURL);
    if (!parentPath.includes("node_modules")) {
      const resolved = resolveTsFile(path.resolve(path.dirname(parentPath), specifier));
      if (resolved) return { url: resolved, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}
`;
  register(`data:text/javascript,${encodeURIComponent(hook)}`);
  // @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
  defineMod = await import("../src/server/mcp/define.ts");
  // @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
  toolsMod = await import("../src/server/mcp/tools/index.ts");
  // @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
  serverMod = await import("../src/server/mcp/server.ts");
});

function getTool(name: string) {
  const tool = toolsMod.allTools.find((t) => t.name === name);
  assert.ok(tool, `Missing MCP tool: ${name}`);
  return tool;
}

function makeActor(opts?: { role?: "super_admin" | "employee"; scope?: ApiKeyScope }) {
  return {
    viaApiKey: true,
    apiKeyScope: opts?.scope ?? { mode: "full", allowedProjectIds: null },
    user: {
      id: 7,
      username: "engbot",
      displayName: "EngBot",
      avatarColor: "#0D9488",
      role: opts?.role ?? "employee",
    },
  } as Parameters<typeof serverMod.createMcpServer>[0];
}

async function connectClient(actor: Parameters<typeof serverMod.createMcpServer>[0], toolsets?: readonly DefineMod.McpToolset[]) {
  const server = serverMod.createMcpServer(actor, toolsets ? { toolsets } : undefined);
  const client = new Client({ name: "tier3-test-client", version: "1.0.0" }, { capabilities: {} });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
    },
  };
}

describe("Tier 3 MCP 110 tools & schemas", () => {
  it("registers all 110 unique snake_case tools with valid toolsets including 3 new Tier 3 tools", () => {
    assert.equal(toolsMod.allTools.length, 110);
    const names = toolsMod.allTools.map((t) => t.name);
    assert.equal(new Set(names).size, 110);
    for (const name of names) {
      assert.match(name, /^[a-z][a-z0-9_]*$/);
    }

    const toolsetSet = new Set<string>(defineMod.MCP_TOOLSETS);
    for (const tool of toolsMod.allTools) {
      assert.ok(tool.toolset && toolsetSet.has(tool.toolset), `Invalid toolset on ${tool.name}: ${String(tool.toolset)}`);
    }

    const coreNames = toolsMod.allTools
      .filter((t) => t.toolset === "core")
      .map((t) => t.name)
      .sort();
    assert.deepEqual(coreNames, [
      "get_dashboard",
      "global_search",
      "list_disciplines",
      "list_projects",
      "list_task_options",
      "list_users",
      "whoami",
    ]);

    const rollup = getTool("project_weekly_rollup");
    assert.equal(rollup.readOnly, true);
    assert.equal(rollup.toolset, "reports");
    assert.equal(z.object(rollup.input).safeParse({ project: "PJ", week: "2026-12-01" }).success, true);
    assert.equal(z.object(rollup.input).safeParse({ project: "PJ", week: "2026-02-30" }).success, false);

    const listTpl = getTool("list_task_templates");
    assert.equal(listTpl.readOnly, true);
    assert.equal(listTpl.toolset, "tasks");
    assert.equal(z.object(listTpl.input).safeParse({ project: "PJ", includeOrg: false }).success, true);

    const applyTpl = getTool("apply_task_template");
    assert.ok(!applyTpl.readOnly && !applyTpl.destructive && !applyTpl.adminOnly);
    assert.equal(applyTpl.toolset, "tasks");
    assert.equal(
      z.object(applyTpl.input).safeParse({
        templateId: 5,
        project: "PJ",
        baseDate: "2026-12-03",
        assignee: "me",
        idempotencyPrefix: "sprint-1",
      }).success,
      true,
    );
    assert.equal(z.object(applyTpl.input).safeParse({ templateId: 0 }).success, false);
  });
});

describe("Tier 3 MCP toolset scoping & caching", () => {
  it("parses ?toolsets= safely ignoring invalid/empty tokens and treating omitted/all as undefined", () => {
    assert.deepEqual(defineMod.MCP_TOOLSETS, [
      "core",
      "tasks",
      "follow_ups",
      "docs",
      "projects",
      "reports",
      "proposals",
      "admin",
    ]);
    assert.equal(defineMod.parseToolsetsParam(undefined), undefined);
    assert.equal(defineMod.parseToolsetsParam(null), undefined);
    assert.equal(defineMod.parseToolsetsParam(""), undefined);
    assert.equal(defineMod.parseToolsetsParam(" ,  , "), undefined);
    assert.equal(defineMod.parseToolsetsParam("all"), undefined);
    assert.equal(defineMod.parseToolsetsParam("core,all"), undefined);
    assert.equal(defineMod.parseToolsetsParam("bogus,invalid"), undefined);
    assert.equal(defineMod.parseToolsetsParam(defineMod.MCP_TOOLSETS.join(",")), undefined);
    assert.deepEqual(defineMod.parseToolsetsParam("reports, bogus, core, , reports"), ["core", "reports"]);
  });

  it("filters and caches tools cleanly while preserving full 110-tool backward compatibility when omitted", async () => {
    const fullAdmin = serverMod.getFilteredMcpTools(true, { mode: "full", allowedProjectIds: null });
    assert.equal(fullAdmin.length, 110);

    const coreOnly = serverMod.getFilteredMcpTools(false, { mode: "standard", allowedProjectIds: [1] }, ["core"]);
    assert.equal(coreOnly.length, 7);

    const reportsRo = serverMod.getFilteredMcpTools(false, { mode: "read_only", allowedProjectIds: null }, ["reports"]);
    assert.deepEqual(
      reportsRo.map((t) => t.name).sort(),
      ["list_project_work_logs", "list_task_work_logs", "list_weekly_reports", "project_weekly_rollup", "weekly_report_draft"],
    );

    const a = serverMod.getFilteredMcpTools(false, { mode: "standard", allowedProjectIds: null }, ["proposals", "core"]);
    const b = serverMod.getFilteredMcpTools(false, { mode: "standard", allowedProjectIds: null }, ["core", "proposals"]);
    assert.equal(a, b);
    assert.equal(a.length, 11);

    const conn = await connectClient(makeActor({ role: "super_admin" }), ["core", "proposals"]);
    try {
      const listed = await conn.client.listTools();
      assert.equal(listed.tools.length, 11);
      assert.ok(listed.tools.some((t) => t.name === "whoami"));
      assert.ok(listed.tools.some((t) => t.name === "submit_proposal_batch"));
      assert.ok(!listed.tools.some((t) => t.name === "create_task"));
    } finally {
      await conn.close();
    }
  });
});

describe("Tier 3 MCP native prompts & resources", () => {
  it("lists and renders all 5 native MCP prompts over InMemoryTransport", async () => {
    const conn = await connectClient(makeActor());
    try {
      const { prompts } = await conn.client.listPrompts();
      const names = prompts.map((p) => p.name).sort();
      assert.deepEqual(names, [
        "daily_standup_brief",
        "draft_external_chase",
        "ingest_meeting_mom",
        "kb_semantic_audit",
        "weekly_report_compile",
      ]);

      const standup = await conn.client.getPrompt({
        name: "daily_standup_brief",
        arguments: { project: "PJ", discipline: "electrical" },
      });
      assert.match(String(standup.messages[0]?.content.type === "text" ? standup.messages[0].content.text : ""), /PJ/);
      assert.match(String(standup.messages[0]?.content.type === "text" ? standup.messages[0].content.text : ""), /electrical/);

      const mom = await conn.client.getPrompt({
        name: "ingest_meeting_mom",
        arguments: { project: "PJ", meetingDate: "2026-12-03", useProposals: "true" },
      });
      const momText = mom.messages[0]?.content.type === "text" ? mom.messages[0].content.text : "";
      assert.match(momText, /2026-12-03/);
      assert.match(momText, /submit_proposal_batch/);

      const chase = await conn.client.getPrompt({
        name: "draft_external_chase",
        arguments: { project: "PJ", externalParty: "VendorX", lang: "en" },
      });
      const chaseText = chase.messages[0]?.content.type === "text" ? chase.messages[0].content.text : "";
      assert.match(chaseText, /get_external_chase_list/);
      assert.match(chaseText, /VendorX/);

      const audit = await conn.client.getPrompt({
        name: "kb_semantic_audit",
        arguments: { project: "PJ" },
      });
      const auditText = audit.messages[0]?.content.type === "text" ? audit.messages[0].content.text : "";
      assert.match(auditText, /lint_project_docs/);
      assert.match(auditText, /知识库巡检规则/);

      const weekly = await conn.client.getPrompt({
        name: "weekly_report_compile",
        arguments: { project: "PJ", week: "2026-12-01" },
      });
      const weeklyText = weekly.messages[0]?.content.type === "text" ? weekly.messages[0].content.text : "";
      assert.match(weeklyText, /project_weekly_rollup/);
      assert.match(weeklyText, /2026-12-01/);
    } finally {
      await conn.close();
    }
  });

  it("exposes all 3 resource templates and enforces actor & allowedProjectIds permissions", async () => {
    globalThis.__tier3McpResourceHooks = {
      getProjectContext: async (actor, key, opts) => {
        const a = actor as { apiKeyScope?: ApiKeyScope };
        if (key === "SECRET" && a.apiKeyScope?.allowedProjectIds && !a.apiKeyScope.allowedProjectIds.includes(99)) {
          throw new Error("forbidden: Project outside API key scope");
        }
        return { project: { key }, opts };
      },
      getTask: async (actor, key) => {
        const a = actor as { apiKeyScope?: ApiKeyScope };
        if (String(key).startsWith("SECRET-") && a.apiKeyScope?.allowedProjectIds && !a.apiKeyScope.allowedProjectIds.includes(99)) {
          throw new Error("not_found: Task not found");
        }
        return { key, dependencyRisk: null };
      },
      getDoc: async (actor, id) => {
        const a = actor as { apiKeyScope?: ApiKeyScope };
        if (id === 999 && a.apiKeyScope?.allowedProjectIds && !a.apiKeyScope.allowedProjectIds.includes(99)) {
          throw new Error("not_found: Document not found");
        }
        return { id, title: "Spec" };
      },
    };

    const scopedConn = await connectClient(makeActor({ scope: { mode: "read_only", allowedProjectIds: [1] } }));
    try {
      const { resourceTemplates } = await scopedConn.client.listResourceTemplates();
      const uris = resourceTemplates.map((r) => r.uriTemplate).sort();
      assert.deepEqual(uris, [
        "engdeck://docs/{id}",
        "engdeck://projects/{key}/context",
        "engdeck://tasks/{key}",
      ]);

      const projRes = await scopedConn.client.readResource({ uri: "engdeck://projects/PJ/context" });
      assert.equal(projRes.contents[0]?.mimeType, "application/json");
      assert.deepEqual((() => { const c = projRes.contents[0]; assert.ok(c && "text" in c); return JSON.parse(c.text); })(), {
        project: { key: "PJ" },
        opts: { include: "all" },
      });

      const taskRes = await scopedConn.client.readResource({ uri: "engdeck://tasks/PJ-12" });
      assert.deepEqual((() => { const c = taskRes.contents[0]; assert.ok(c && "text" in c); return JSON.parse(c.text); })(), { key: "PJ-12", dependencyRisk: null });

      const docRes = await scopedConn.client.readResource({ uri: "engdeck://docs/42" });
      assert.deepEqual((() => { const c = docRes.contents[0]; assert.ok(c && "text" in c); return JSON.parse(c.text); })(), { id: 42, title: "Spec" });

      await assert.rejects(() => scopedConn.client.readResource({ uri: "engdeck://docs/abc" }), /Invalid document id/);
      await assert.rejects(() => scopedConn.client.readResource({ uri: "engdeck://projects/SECRET/context" }));
      await assert.rejects(() => scopedConn.client.readResource({ uri: "engdeck://tasks/SECRET-1" }));
      await assert.rejects(() => scopedConn.client.readResource({ uri: "engdeck://docs/999" }));
    } finally {
      globalThis.__tier3McpResourceHooks = undefined;
      await scopedConn.close();
    }
  });
});

describe("Tier 3 MCP INSTRUCTIONS & bridge parity", () => {
  it("documents 110 tools, toolsets, prompts, resources, rollup, workflow gates, templates, and WeCom/Feishu webhooks without Slack/SMTP", () => {
    const inst = serverMod.INSTRUCTIONS;
    const requiredTokens = [
      "110 tools",
      "?toolsets=",
      "X-EngDeck-Toolsets",
      "ENGDECK_MCP_TOOLSETS",
      "daily_standup_brief",
      "ingest_meeting_mom",
      "draft_external_chase",
      "kb_semantic_audit",
      "weekly_report_compile",
      "engdeck://projects/{key}/context",
      "engdeck://tasks/{key}",
      "engdeck://docs/{id}",
      "project_weekly_rollup",
      "list_task_templates",
      "apply_task_template",
      "weekStartDay",
      "workflowRules",
      "dependencyRisk",
      "generic_json",
      "wecom_markdown",
      "feishu_card",
      "notificationPrefs",
    ];
    for (const token of requiredTokens) {
      assert.ok(inst.includes(token), `INSTRUCTIONS missing ${token}`);
    }
    assert.ok(!/\bslack\b/i.test(inst), "INSTRUCTIONS must not mention Slack");
    assert.ok(!/\bsmtp\b/i.test(inst), "INSTRUCTIONS must not mention SMTP");
    assert.ok(!inst.includes("propose_only"), "INSTRUCTIONS must not mention propose_only");

    const bridgeSource = fs.readFileSync(path.join(process.cwd(), "mcp-bridge/engdeck-mcp.mjs"), "utf8");
    assert.ok(bridgeSource.includes("--toolsets"));
    assert.ok(bridgeSource.includes("ENGDECK_MCP_TOOLSETS"));
    assert.ok(bridgeSource.includes("X-EngDeck-Toolsets"));
  });
});
