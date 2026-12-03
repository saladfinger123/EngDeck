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
const DISPATCH = stub("export async function enqueueWebhookEvent() {} export async function processDueDeliveries() {}");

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
  if (context.parentURL?.includes("/src/server/") && (specifier.endsWith("/webhooks/dispatch") || (context.parentURL?.includes("/src/server/webhooks/") && specifier.endsWith("/dispatch")))) {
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

describe("Tier 2 MCP tool registry & permissions", () => {
  const TIER2_TOOLS = [
    "submit_proposal_batch",
    "list_proposals",
    "get_proposal",
    "withdraw_proposal",
    "list_external_parties",
    "upsert_external_party",
    "get_external_chase_list",
    "list_deleted_docs",
    "restore_doc",
    "export_doc_markdown",
  ] as const;

  const READ_ONLY_TIER2 = [
    "list_proposals",
    "get_proposal",
    "list_external_parties",
    "get_external_chase_list",
    "list_deleted_docs",
    "export_doc_markdown",
  ] as const;

  const STANDARD_WRITE_TIER2 = [
    "submit_proposal_batch",
    "withdraw_proposal",
    "upsert_external_party",
    "restore_doc",
  ] as const;

  it("registers at least 107 tools with unique snake_case names including all 10 Tier 2 tools", () => {
    assert.ok(toolsMod.allTools.length >= 107);
    const names = toolsMod.allTools.map((t) => t.name);
    assert.equal(new Set(names).size, toolsMod.allTools.length);
    for (const name of names) {
      assert.match(name, /^[a-z][a-z0-9_]*$/);
    }
    for (const name of TIER2_TOOLS) {
      assert.ok(names.includes(name), `Expected Tier 2 tool ${name} in allTools`);
    }
  });

  it("assigns expected readOnly / destructive / adminOnly flags and filters read_only / standard / full cleanly", () => {
    for (const name of READ_ONLY_TIER2) {
      const t = getTool(name);
      assert.equal(t.readOnly, true, `${name} should be readOnly`);
      assert.ok(!t.destructive, `${name} should not be destructive`);
      assert.ok(!t.adminOnly, `${name} should not be adminOnly`);
    }
    for (const name of STANDARD_WRITE_TIER2) {
      const t = getTool(name);
      assert.ok(!t.readOnly, `${name} should be a write tool`);
      assert.ok(!t.destructive, `${name} should not be destructive`);
      assert.ok(!t.adminOnly, `${name} should not be adminOnly`);
    }

    const readOnlyScope: ApiKeyScope = { mode: "read_only", allowedProjectIds: null };
    const standardScope: ApiKeyScope = { mode: "standard", allowedProjectIds: [1] };
    const fullScoped: ApiKeyScope = { mode: "full", allowedProjectIds: [1] };
    const fullUnscoped: ApiKeyScope = { mode: "full", allowedProjectIds: null };

    const roTools = serverMod.getFilteredMcpTools(false, readOnlyScope);
    for (const name of READ_ONLY_TIER2) {
      assert.ok(roTools.some((t) => t.name === name), `read_only should include ${name}`);
    }
    for (const name of STANDARD_WRITE_TIER2) {
      assert.ok(!roTools.some((t) => t.name === name), `read_only should exclude ${name}`);
    }

    const stdTools = serverMod.getFilteredMcpTools(false, standardScope);
    for (const name of TIER2_TOOLS) {
      assert.ok(stdTools.some((t) => t.name === name), `standard should include ${name}`);
    }
    assert.ok(!stdTools.some((t) => t.destructive || t.adminOnly));

    const fullNonAdmin = serverMod.getFilteredMcpTools(false, fullScoped);
    for (const name of TIER2_TOOLS) {
      assert.ok(fullNonAdmin.some((t) => t.name === name), `full should include ${name}`);
    }

    const fullAdmin = serverMod.getFilteredMcpTools(true, fullUnscoped);
    assert.equal(fullAdmin.length, toolsMod.allTools.length);

    const server = serverMod.createMcpServer({
      viaApiKey: true,
      apiKeyScope: standardScope,
      user: { id: 1, username: "bot", displayName: "Bot", avatarColor: "#000000", role: "employee" },
    } as Parameters<typeof serverMod.createMcpServer>[0]);
    assert.ok(server);
  });
});

describe("Tier 2 MCP Zod input schemas", () => {
  it("validates submit_proposal_batch with $tempId cross-references, dryRun, and 1..50 limits", () => {
    const schema = z.object(getTool("submit_proposal_batch").input);
    const valid = schema.safeParse({
      batchTitle: "Vendor A Email Triage",
      dryRun: true,
      items: [
        {
          tempId: "$t1",
          operation: "create_task",
          payload: { project: "PJ", title: "【Vendor A】Submit GA drawing", discipline: "mechanical" },
        },
        {
          operation: "create_task",
          payload: { project: "PJ", title: "Follow up Vendor A", parent: "$t1" },
        },
        {
          operation: "add_follow_up",
          targetRef: "$t1",
          payload: { summary: "Sent reminder", detail: "Requested rev 01 by Friday." },
        },
        {
          tempId: "$d1",
          operation: "create_doc",
          payload: { scope: "project", project: "PJ", title: "MOM Vendor A", markdown: "# Notes" },
        },
        {
          operation: "append_doc",
          targetRef: "$d1",
          payload: { heading: "Update", markdown: "Confirmed delivery." },
        },
      ],
    });
    assert.equal(valid.success, true);

    assert.equal(schema.safeParse({ items: [] }).success, false);
    assert.equal(
      schema.safeParse({
        items: Array.from({ length: 51 }, (_, i) => ({
          operation: "create_task",
          payload: { project: "PJ", title: `Task ${i}` },
        })),
      }).success,
      false,
    );
    assert.equal(
      schema.safeParse({
        items: [{ tempId: "t1_missing_dollar", operation: "create_task", payload: { project: "PJ", title: "X" } }],
      }).success,
      false,
    );
    assert.equal(
      schema.safeParse({
        items: [{ operation: "delete_task", payload: { task: "PJ-1" } }],
      }).success,
      false,
    );
  });

  it("validates proposal query/withdraw, external party, chase list, KB trash/export, and task externalPartyId schemas", () => {
    assert.equal(
      z.object(getTool("list_proposals").input).safeParse({ project: "PJ", status: "pending", page: 1, pageSize: 20 }).success,
      true,
    );
    assert.equal(z.object(getTool("get_proposal").input).safeParse({ id: 42 }).success, true);
    assert.equal(z.object(getTool("get_proposal").input).safeParse({ id: 0 }).success, false);
    assert.equal(z.object(getTool("withdraw_proposal").input).safeParse({ batchId: "batch-123" }).success, true);

    assert.equal(
      z.object(getTool("list_external_parties").input).safeParse({ project: "PJ", includeGlobal: true, query: "Vendor" }).success,
      true,
    );
    assert.equal(
      z.object(getTool("upsert_external_party").input).safeParse({
        project: "PJ",
        name: "Vendor A",
        shortCode: "VA",
        discipline: "electrical",
        email: "pm@vendor.example",
      }).success,
      true,
    );
    assert.equal(
      z.object(getTool("get_external_chase_list").input).safeParse({
        project: "PJ",
        locale: "zh-CN",
        minWaitingDays: 5,
      }).success,
      true,
    );

    assert.equal(
      z.object(getTool("list_deleted_docs").input).safeParse({ scope: "project", project: "PJ", limit: 25 }).success,
      true,
    );
    assert.equal(z.object(getTool("restore_doc").input).safeParse({ docId: 99 }).success, true);
    assert.equal(
      z.object(getTool("export_doc_markdown").input).safeParse({ docId: 99, includeChildren: true }).success,
      true,
    );

    const createTaskSchema = z.object(getTool("create_task").input);
    assert.equal(createTaskSchema.safeParse({ project: "PJ", title: "T", externalPartyId: 12 }).success, true);
    assert.equal(createTaskSchema.safeParse({ project: "PJ", title: "T", externalPartyId: null }).success, true);
    assert.equal(createTaskSchema.safeParse({ project: "PJ", title: "T", externalPartyId: -1 }).success, false);

    const updateTaskSchema = z.object(getTool("update_task").input);
    assert.equal(updateTaskSchema.safeParse({ task: "PJ-1", externalPartyId: 12 }).success, true);
    assert.equal(updateTaskSchema.safeParse({ task: "PJ-1", externalPartyId: null }).success, true);
  });
});

describe("Tier 2 MCP INSTRUCTIONS parity", () => {
  it("documents proposal batch workflow ($tempId, dryRun, preserved key modes), external parties/SLA, Excel round-trip, and KB trash/export", () => {
    const inst = serverMod.INSTRUCTIONS;
    const requiredTokens = [
      "read_only / standard / full",
      "submit_proposal_batch",
      "$tempId",
      "dryRun",
      "list_proposals",
      "get_proposal",
      "withdraw_proposal",
      "list_external_parties",
      "upsert_external_party",
      "get_external_chase_list",
      "externalPartyId",
      "waitingWarnDays",
      "waitingEscalateDays",
      "list_deleted_docs",
      "restore_doc",
      "export_doc_markdown",
      "KEY-N",
      "[CF:<key>]",
    ];
    for (const token of requiredTokens) {
      assert.ok(inst.includes(token), `INSTRUCTIONS missing ${token}`);
    }
    assert.ok(!inst.includes("propose_only"), "INSTRUCTIONS must not mention propose_only");
  });
});
