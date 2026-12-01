import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const stub = (code) => `data:text/javascript,${encodeURIComponent(code)}`;

const EMPTY = stub("export default {};");
const REACT = stub("export const cache = (fn) => fn; export default {};");
const NEXT_SERVER = stub(
  "export function cookies() {} export function headers() {} export class NextResponse { static json(body, init) { return new Response(JSON.stringify(body), { status: init && init.status || 200, headers: { 'content-type': 'application/json', ...(init && init.headers || {}) } }); } }",
);
const DRIZZLE = stub(`
export const eq = (a, b) => ({ eq: [a, b] });
export const and = (...a) => ({ and: a });
export const or = (...a) => ({ or: a });
export const asc = (a) => a;
export const desc = (a) => a;
export const isNull = (a) => a;
export const inArray = (a, b) => ({ inArray: [a, b] });
export const ilike = (a, b) => ({ ilike: [a, b] });
export const ne = (a, b) => ({ ne: [a, b] });
export const gt = (a, b) => ({ gt: [a, b] });
export const lt = (a, b) => ({ lt: [a, b] });
export const count = () => ({ count: true });
export function sql() { return { as() { return this; } }; }
sql.raw = () => ({});
`);
const DB = stub(`
const customFieldType = { enumValues: ["text", "number", "date", "select", "multi_select", "user"] };
const projectMemberRole = { enumValues: ["owner", "admin", "member", "viewer"] };
function deep() {
  return new Proxy(function () {}, { get: () => deep(), apply: () => deep() });
}
export const schema = new Proxy({ customFieldType, projectMemberRole }, {
  get(target, prop) { return prop in target ? target[prop] : deep(); },
});
function builder(rows) {
  const b = {
    from() { return b; },
    leftJoin() { return b; },
    innerJoin() { return b; },
    where() { return b; },
    orderBy() { return b; },
    groupBy() { return b; },
    limit() { return b; },
    offset() { return b; },
    set() { return b; },
    values() { return b; },
    returning() { return b; },
    onConflictDoNothing() { return b; },
    for() { return b; },
    then(resolve, reject) { return Promise.resolve(rows).then(resolve, reject); },
  };
  return b;
}
function take(op) {
  const ops = (globalThis.__m14Ops ||= []);
  ops.push(op);
  const q = globalThis.__m14Queue || [];
  const rows = q.length ? q.shift() : [];
  return builder(rows);
}
export const db = {
  select: () => take("select"),
  insert: () => take("insert"),
  update: () => take("update"),
  delete: () => take("delete"),
  execute: () => Promise.resolve([]),
  transaction: (fn) => fn(db),
};
`);
const AUTH = stub(`
export const isAdmin = (actor) => actor.user.role === "super_admin" && (!actor.apiKeyScope || (actor.apiKeyScope.mode === "full" && !(actor.apiKeyScope.allowedProjectIds && actor.apiKeyScope.allowedProjectIds.length)));
export async function getActor() {
  if (globalThis.__m14GetActor) return globalThis.__m14GetActor();
  throw new Error("db down");
}
`);
const DISPATCH = stub("export async function enqueueWebhookEvent() {}");
const TASKS = stub("export async function taskIdFor() { return { id: 1, projectId: 1 }; }");
const TASK_CONFIG = stub("export function slugKey(name) { return String(name || '').toLowerCase(); }");
const CSRF = stub("export function validateCsrfRequest() { return null; } export function isCookieSecure() { return true; }");
const SDK = stub("export class WebStandardStreamableHTTPServerTransport { constructor() {} }");

function real(rel) {
  return pathToFileURL(path.join(root, rel)).href;
}

function serviceHooks(parent, specifier) {
  const table = [
    ["/src/server/services/custom-fields.ts", {
      "../auth": AUTH,
      "../errors": real("src/server/errors.ts"),
      "./common": real("src/server/services/common.ts"),
      "./projects": real("src/server/services/projects.ts"),
      "./task-config": TASK_CONFIG,
      "./tasks": TASKS,
    }],
    ["/src/server/services/projects.ts", {
      "../auth": AUTH,
      "../errors": real("src/server/errors.ts"),
      "../api-key-scope": real("src/server/api-key-scope.ts"),
      "./common": real("src/server/services/common.ts"),
    }],
    ["/src/server/services/common.ts", {
      "../auth": AUTH,
      "../webhooks/dispatch": DISPATCH,
    }],
    ["/src/server/services/messages.ts", {
      "../auth": AUTH,
      "../errors": real("src/server/errors.ts"),
      "../api-key-scope": real("src/server/api-key-scope.ts"),
      "./common": real("src/server/services/common.ts"),
    }],
    ["/src/server/http.ts", {
      "./api-key-scope": real("src/server/api-key-scope.ts"),
      "./auth": AUTH,
      "./csrf": CSRF,
      "./errors": real("src/server/errors.ts"),
    }],
    ["/src/server/services/doc-acl.ts", {
      "../api-key-scope": real("src/server/api-key-scope.ts"),
    }],
    ["/src/server/services/rich-text.ts", {
      "../errors": real("src/server/errors.ts"),
    }],
    ["/src/server/auth.ts", {
      "./api-key-scope": real("src/server/api-key-scope.ts"),
      "./csrf": real("src/server/csrf.ts"),
      "./errors": real("src/server/errors.ts"),
      "./login-rate-limit": real("src/server/login-rate-limit.ts"),
    }],
    ["/src/server/mcp/define.ts", {
      "../task-excel-utils": real("src/server/task-excel-utils.ts"),
    }],
    ["/src/app/api/mcp/route.ts", {
      "@/server/auth": AUTH,
      "@/server/mcp/server": stub("export function createMcpServer() { throw new Error('mcp server should not be constructed'); }"),
    }],
  ];
  for (const [suffix, map] of table) {
    if (parent.endsWith(suffix) && map[specifier]) return map[specifier];
  }
  return undefined;
}

export async function resolve(specifier, context, nextResolve) {
  const parent = context.parentURL || "";
  if (specifier === "server-only") return { url: EMPTY, shortCircuit: true };
  if (specifier === "react") return { url: REACT, shortCircuit: true };
  if (specifier === "next/server" || specifier === "next/headers") return { url: NEXT_SERVER, shortCircuit: true };
  if (specifier === "drizzle-orm" || specifier === "drizzle-orm/pg-core") return { url: DRIZZLE, shortCircuit: true };
  if (specifier.startsWith("@modelcontextprotocol/sdk/")) return { url: SDK, shortCircuit: true };
  if (specifier === "@/db" || specifier === "@/db/schema") return { url: DB, shortCircuit: true };
  if (specifier === "@/lib/project-appearance") return { url: real("src/lib/project-appearance.ts"), shortCircuit: true };
  const hooked = serviceHooks(parent, specifier);
  if (hooked) return { url: hooked, shortCircuit: true };
  if (specifier.startsWith("@/")) {
    const rel = specifier.slice(2);
    return { url: real(`src/${rel}.ts`), shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
