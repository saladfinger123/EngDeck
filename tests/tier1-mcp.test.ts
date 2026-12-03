import assert from "node:assert/strict";
import { register } from "node:module";
import { before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import type { ApiKeyScope } from "../src/server/api-key-scope.ts";
import type * as ServerMod from "../src/server/mcp/server.ts";
import type * as ToolsMod from "../src/server/mcp/tools/index.ts";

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
const DISPATCH = stub("export async function enqueueWebhookEvent() {}");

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
  if (context.parentURL?.includes("/src/server/") && specifier.endsWith("/webhooks/dispatch")) {
    return { url: DISPATCH, shortCircuit: true };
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
  toolsMod = await import("../src/server/mcp/tools/index.ts");
  // @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
  serverMod = await import("../src/server/mcp/server.ts");
});

function getTool(name: string) {
  const tool = toolsMod.allTools.find((t) => t.name === name);
  assert.ok(tool, `Missing MCP tool: ${name}`);
  return tool;
}

describe("Tier 1 MCP tool registry & permissions", () => {
  const NEW_TOOLS = [
    "global_search",
    "bulk_update_tasks",
    "batch_add_follow_ups",
    "distill_task_to_doc",
    "get_doc_revision",
    "restore_doc_revision",
    "get_project_workload",
    "restore_project",
    "list_notifications",
    "mark_notifications_read",
  ] as const;

  it("registers at least 97 tools with unique snake_case names", () => {
    assert.ok(toolsMod.allTools.length >= 97);
    const names = toolsMod.allTools.map((t) => t.name);
    assert.equal(new Set(names).size, toolsMod.allTools.length);
    for (const name of names) {
      assert.match(name, /^[a-z][a-z0-9_]*$/);
    }
    for (const name of NEW_TOOLS) {
      assert.ok(names.includes(name), `Expected new tool ${name} in allTools`);
    }
  });

  it("assigns expected readOnly / destructive / adminOnly flags to Tier 1 tools", () => {
    const readOnlyTools = ["global_search", "get_doc_revision", "get_project_workload", "list_notifications"];
    const standardWriteTools = [
      "bulk_update_tasks",
      "batch_add_follow_ups",
      "distill_task_to_doc",
      "restore_doc_revision",
      "mark_notifications_read",
    ];
    for (const name of readOnlyTools) {
      const t = getTool(name);
      assert.equal(t.readOnly, true, `${name} should be readOnly`);
      assert.ok(!t.destructive, `${name} should not be destructive`);
      assert.ok(!t.adminOnly, `${name} should not be adminOnly`);
    }
    for (const name of standardWriteTools) {
      const t = getTool(name);
      assert.ok(!t.readOnly, `${name} should be a write tool`);
      assert.ok(!t.destructive, `${name} should not be destructive`);
      assert.ok(!t.adminOnly, `${name} should not be adminOnly`);
    }
    const restoreProject = getTool("restore_project");
    assert.ok(!restoreProject.readOnly);
    assert.equal(restoreProject.destructive, true);
    assert.ok(!restoreProject.adminOnly);
  });

  it("caches filtered tool lists per (accessMode, effectiveAdmin) and enforces scope rules", () => {
    const readOnlyScope: ApiKeyScope = { mode: "read_only", allowedProjectIds: null };
    const standardScope: ApiKeyScope = { mode: "standard", allowedProjectIds: [1] };
    const fullScoped: ApiKeyScope = { mode: "full", allowedProjectIds: [1] };
    const fullUnscoped: ApiKeyScope = { mode: "full", allowedProjectIds: null };

    const roA = serverMod.getFilteredMcpTools(false, readOnlyScope);
    const roB = serverMod.getFilteredMcpTools(true, { mode: "read_only", allowedProjectIds: [9] });
    assert.equal(roA, roB, "read_only should hit same cached tool list regardless of admin flag or project whitelist");
    assert.ok(roA.every((t) => t.readOnly === true && !t.adminOnly));
    assert.ok(roA.some((t) => t.name === "global_search"));
    assert.ok(roA.some((t) => t.name === "list_notifications"));
    assert.ok(!roA.some((t) => t.name === "bulk_update_tasks"));

    const stdA = serverMod.getFilteredMcpTools(false, standardScope);
    const stdB = serverMod.getFilteredMcpTools(true, { mode: "standard", allowedProjectIds: null });
    assert.equal(stdA, stdB, "standard should hit same cached tool list regardless of admin flag");
    assert.ok(stdA.some((t) => t.name === "bulk_update_tasks"));
    assert.ok(stdA.some((t) => t.name === "batch_add_follow_ups"));
    assert.ok(stdA.some((t) => t.name === "distill_task_to_doc"));
    assert.ok(stdA.some((t) => t.name === "restore_doc_revision"));
    assert.ok(stdA.some((t) => t.name === "mark_notifications_read"));
    assert.ok(!stdA.some((t) => t.destructive || t.adminOnly));
    assert.ok(!stdA.some((t) => t.name === "restore_project"));

    const fullNonAdmin = serverMod.getFilteredMcpTools(false, fullUnscoped);
    const fullAdminProjectScoped = serverMod.getFilteredMcpTools(true, fullScoped);
    assert.equal(fullNonAdmin, fullAdminProjectScoped, "project-scoped super_admin should share non-admin full cache");
    assert.ok(fullNonAdmin.some((t) => t.name === "restore_project"));
    assert.ok(!fullNonAdmin.some((t) => t.adminOnly));

    const fullAdmin = serverMod.getFilteredMcpTools(true, fullUnscoped);
    assert.equal(fullAdmin.length, toolsMod.allTools.length);
    assert.equal(serverMod.getFilteredMcpTools(true, undefined), fullAdmin);

    const server = serverMod.createMcpServer({
      viaApiKey: true,
      apiKeyScope: standardScope,
      user: { id: 1, username: "bot", displayName: "Bot", avatarColor: "#000000", role: "employee" },
    } as Parameters<typeof serverMod.createMcpServer>[0]);
    assert.ok(server);
  });
});

describe("Tier 1 MCP Zod input schemas", () => {
  it("validates upgraded fields on create_task, update_task, search_tasks, add_task_follow_up", () => {
    const createSchema = z.object(getTool("create_task").input);
    const okCreate = createSchema.safeParse({
      project: "PJ",
      title: "【HVAC】Chiller Piping Check",
      description: "| Item | Qty |\n| --- | --- |\n| Valve | 2 |",
      descriptionFormat: "markdown",
      discipline: "hvac",
      idempotencyKey: "mail-msg-001",
      sourceRef: {
        kind: "email",
        subject: "RE: Chiller Piping Check",
        sender: "client@example.com",
        date: "2026-12-02",
        url: "https://mail.example.com/1",
      },
    });
    assert.equal(okCreate.success, true);
    assert.equal(
      createSchema.safeParse({ project: "PJ", title: "Bad", descriptionFormat: "rst" }).success,
      false,
    );
    assert.equal(
      createSchema.safeParse({
        project: "PJ",
        title: "XSS sourceRef",
        sourceRef: { kind: "email", url: "javascript:alert(1)" },
      }).success,
      false,
    );

    const updateSchema = z.object(getTool("update_task").input);
    assert.equal(
      updateSchema.safeParse({
        task: "PJ-1",
        descriptionFormat: "markdown",
        discipline: "electrical",
        expectedUpdatedAt: "2026-12-02T10:00:00.000Z",
        sourceRef: { kind: "meeting", subject: "Weekly Sync" },
      }).success,
      true,
    );
    assert.equal(
      updateSchema.safeParse({ task: "PJ-1", expectedUpdatedAt: "not-a-timestamp" }).success,
      false,
    );

    const searchTasksSchema = z.object(getTool("search_tasks").input);
    assert.equal(searchTasksSchema.safeParse({ discipline: "piping" }).success, true);

    const followUpSchema = z.object(getTool("add_task_follow_up").input);
    assert.equal(
      followUpSchema.safeParse({
        task: "PJ-1",
        summary: "Sent reply",
        detail: "Confirmed delivery schedule.",
        idempotencyKey: "fu-001",
        sourceRef: { kind: "rfq", ref: "RFQ-2026-09" },
      }).success,
      true,
    );
  });

  it("validates upgraded fields on create_doc, search_docs, and get_project_context", () => {
    const createDocSchema = z.object(getTool("create_doc").input);
    assert.equal(
      createDocSchema.safeParse({ title: "Spec", scope: "project", project: "PJ", idempotencyKey: "doc-001" }).success,
      true,
    );

    const searchDocsSchema = z.object(getTool("search_docs").input);
    assert.equal(
      searchDocsSchema.safeParse({
        query: "cable",
        project: "PJ",
        docNo: "PJ-EL-001",
        discipline: "electrical",
        docStatus: "effective",
        docType: "baseline",
      }).success,
      true,
    );

    const ctxSchema = z.object(getTool("get_project_context").input);
    assert.equal(
      ctxSchema.safeParse({
        project: "PJ",
        include: ["docs", "openTasks", "milestones", "members", "customFields"],
        maxChars: 12000,
      }).success,
      true,
    );
    assert.equal(ctxSchema.safeParse({ project: "PJ", include: "all", maxChars: 4000 }).success, true);
    assert.equal(ctxSchema.safeParse({ project: "PJ", include: [] }).success, false);
    assert.equal(ctxSchema.safeParse({ project: "PJ", maxChars: 100 }).success, false);
  });

  it("validates all 10 new tool schemas including batch limits", () => {
    const bulkSchema = z.object(getTool("bulk_update_tasks").input);
    assert.equal(bulkSchema.safeParse({ tasks: ["PJ-1", 2], status: "in_progress" }).success, true);
    assert.equal(bulkSchema.safeParse({ tasks: [], status: "in_progress" }).success, false);
    assert.equal(
      bulkSchema.safeParse({ tasks: Array.from({ length: 51 }, (_, i) => i + 1), status: "in_progress" }).success,
      false,
    );

    const batchFuSchema = z.object(getTool("batch_add_follow_ups").input);
    assert.equal(
      batchFuSchema.safeParse({
        items: [{ task: "PJ-1", summary: "Done", detail: "Checked", idempotencyKey: "b-1", sourceRef: { kind: "document", ref: "D-1" } }],
      }).success,
      true,
    );
    assert.equal(batchFuSchema.safeParse({ items: [] }).success, false);
    assert.equal(
      batchFuSchema.safeParse({
        items: Array.from({ length: 51 }, (_, i) => ({ task: i + 1, summary: "s", detail: "d" })),
      }).success,
      false,
    );

    assert.equal(
      z.object(getTool("global_search").input).safeParse({
        query: "pump",
        project: "PJ",
        discipline: "mechanical",
        docStatus: "effective",
        docNo: "DOC-01",
      }).success,
      true,
    );
    assert.equal(z.object(getTool("distill_task_to_doc").input).safeParse({ task: "PJ-1", mode: "create" }).success, true);
    assert.equal(z.object(getTool("get_doc_revision").input).safeParse({ docId: 10, revisionId: 2 }).success, true);
    assert.equal(z.object(getTool("restore_doc_revision").input).safeParse({ docId: 10, revisionId: 2 }).success, true);
    assert.equal(z.object(getTool("get_project_workload").input).safeParse({ project: "PJ" }).success, true);
    assert.equal(z.object(getTool("restore_project").input).safeParse({ project: "PJ" }).success, true);
    assert.equal(z.object(getTool("list_notifications").input).safeParse({ unread: true, limit: 20 }).success, true);
    assert.equal(z.object(getTool("mark_notifications_read").input).safeParse({ all: true }).success, true);
  });
});

describe("Tier 1 MCP INSTRUCTIONS coverage", () => {
  it("documents markdown/table parity, traceability, concurrency, context budgets, and all new tools", () => {
    const inst = serverMod.INSTRUCTIONS;
    const requiredTokens = [
      'descriptionFormat="markdown"',
      "<table>",
      "discipline",
      "idempotencyKey",
      "sourceRef",
      "expectedUpdatedAt",
      "get_project_context",
      "global_search",
      "bulk_update_tasks",
      "batch_add_follow_ups",
      "distill_task_to_doc",
      "get_doc_revision",
      "restore_doc_revision",
      "get_project_workload",
      "restore_project",
      "list_notifications",
      "mark_notifications_read",
    ];
    for (const token of requiredTokens) {
      assert.ok(inst.includes(token), `INSTRUCTIONS missing ${token}`);
    }
  });
});
