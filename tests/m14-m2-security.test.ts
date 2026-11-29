import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createServer, type Server } from "node:http";
import { register } from "node:module";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { once } from "node:events";

register("./m14-loader.mjs", import.meta.url);

// @ts-expect-error Node --experimental-strip-types requires an explicit .ts extension
import { ApiError, mapDbError } from "../src/server/errors.ts";
// @ts-expect-error Node --experimental-strip-types requires an explicit .ts extension
import { checkRestApiKeyAccess, intersectAllowedProjects, isMcpToolAllowed, isProjectScopedKey, normalizeAccessMode, type ApiKeyScope } from "../src/server/api-key-scope.ts";
// @ts-expect-error Node --experimental-strip-types requires an explicit .ts extension
import { shouldSnapshotDoc } from "../src/server/services/doc-snapshot.ts";
import type { Actor } from "../src/server/auth.ts";

type QueueGlobal = typeof globalThis & {
  __m14Queue?: unknown[][];
  __m14Ops?: string[];
  __m14GetActor?: () => Promise<unknown>;
};

const g = globalThis as QueueGlobal;

function useQueue(rows: unknown[][]) {
  g.__m14Ops = [];
  g.__m14Queue = rows.map((row) => row);
}

function ops() {
  return g.__m14Ops ?? [];
}

const admin = { user: { id: 1, role: "super_admin" }, viaApiKey: false } as unknown as Actor;
const member = { user: { id: 7, role: "member" }, viaApiKey: false } as unknown as Actor;

function scoped(mode: ApiKeyScope["mode"], projects: number[] | null = [4]): Actor {
  return { user: { id: 7, role: "member" }, viaApiKey: true, apiKeyScope: { mode, allowedProjectIds: projects } } as unknown as Actor;
}

async function loadServices() {
  // @ts-expect-error Node --experimental-strip-types requires an explicit .ts extension
  const fields = await import("../src/server/services/custom-fields.ts");
  // @ts-expect-error Node --experimental-strip-types requires an explicit .ts extension
  const projects = await import("../src/server/services/projects.ts");
  // @ts-expect-error Node --experimental-strip-types requires an explicit .ts extension
  const messages = await import("../src/server/services/messages.ts");
  // @ts-expect-error Node --experimental-strip-types requires an explicit .ts extension
  const http = await import("../src/server/http.ts");
  // @ts-expect-error Node --experimental-strip-types requires an explicit .ts extension
  const common = await import("../src/server/services/common.ts");
  // @ts-expect-error Node --experimental-strip-types requires an explicit .ts extension
  const acl = await import("../src/server/services/doc-acl.ts");
  // @ts-expect-error Node --experimental-strip-types requires an explicit .ts extension
  const mcp = await import("../src/app/api/mcp/route.ts");
  return { fields, projects, messages, http, common, acl, mcp };
}

const services = loadServices();

function requestOf(headers: Record<string, string>, body: ReadableStream<Uint8Array> | null): Request {
  return { headers: new Headers(headers), body, formData: async () => new FormData() } as Request;
}

describe("M14 API key scope matrix", () => {
  it("fails closed and treats only non-empty project allow-lists as project scoped", () => {
    assert.equal(normalizeAccessMode("nope"), "read_only");
    assert.equal(isProjectScopedKey(undefined), false);
    assert.equal(isProjectScopedKey({ mode: "full", allowedProjectIds: null }), false);
    assert.equal(isProjectScopedKey({ mode: "full", allowedProjectIds: [] }), false);
    assert.equal(isProjectScopedKey({ mode: "read_only", allowedProjectIds: [9] }), true);
    assert.deepEqual(intersectAllowedProjects(null, { mode: "standard", allowedProjectIds: [2, 3] }), [2, 3]);
    assert.deepEqual(intersectAllowedProjects([1, 2, 3], { mode: "standard", allowedProjectIds: [2] }), [2]);
  });

  it("blocks messages for every project-scoped key, including full mode, before other checks", () => {
    const scope: ApiKeyScope = { mode: "full", allowedProjectIds: [1] };
    assert.match(checkRestApiKeyAccess("GET", "/api/v1/messages", scope) ?? "", /direct messages/);
    assert.match(checkRestApiKeyAccess("POST", "/api/v1/messages/thread", scope) ?? "", /direct messages/);
    assert.equal(checkRestApiKeyAccess("POST", "/api/v1/messages", { mode: "full", allowedProjectIds: null }), null);
    assert.equal(checkRestApiKeyAccess("GET", "/api/v1/tasks", undefined), null);
  });

  it("enforces read-only, standard, and destructive MCP tool rules", () => {
    const readOnly: ApiKeyScope = { mode: "read_only", allowedProjectIds: null };
    const standard: ApiKeyScope = { mode: "standard", allowedProjectIds: [1] };
    const full: ApiKeyScope = { mode: "full", allowedProjectIds: null };
    assert.match(checkRestApiKeyAccess("POST", "/api/v1/tasks", readOnly) ?? "", /GET and HEAD/);
    assert.equal(checkRestApiKeyAccess("GET", "/api/v1/tasks", readOnly), null);
    assert.match(checkRestApiKeyAccess("DELETE", "/api/v1/tasks/1", standard) ?? "", /DELETE/);
    assert.match(checkRestApiKeyAccess("POST", "/api/v1/users", standard) ?? "", /administrative/);
    assert.match(checkRestApiKeyAccess("POST", "/api/v1/config/custom-fields", standard) ?? "", /administrative/);
    assert.equal(checkRestApiKeyAccess("POST", "/api/v1/tasks", standard), null);
    assert.equal(isMcpToolAllowed({ destructive: true }, true, standard), false);
    assert.equal(isMcpToolAllowed({ destructive: true }, true, full), true);
    assert.equal(isMcpToolAllowed({ readOnly: true }, false, readOnly), true);
    assert.equal(isMcpToolAllowed({ readOnly: false }, false, readOnly), false);
    assert.equal(isMcpToolAllowed({ adminOnly: true }, true, standard), false);
    assert.equal(isMcpToolAllowed({ adminOnly: true }, true, full), true);
    assert.equal(isMcpToolAllowed({ adminOnly: true }, false, full), false);
  });
});

describe("M14 org doc permission matrix", () => {
  it("keeps org wiki edits open and limits delete or move to the author or an admin", async () => {
    const { acl } = await services;
    const scopedKey: ApiKeyScope = { mode: "standard", allowedProjectIds: [1] };
    assert.equal(acl.projectScopedBlocksNonProject(scopedKey, "org"), true);
    assert.equal(acl.projectScopedBlocksNonProject(scopedKey, "department"), true);
    assert.equal(acl.projectScopedBlocksNonProject(scopedKey, "project"), false);
    assert.equal(acl.projectScopedBlocksNonProject(undefined, "org"), false);
    assert.equal(acl.orgDeleteOrMoveAllowed(false, 5, 5), true);
    assert.equal(acl.orgDeleteOrMoveAllowed(true, 5, 6), true);
    assert.equal(acl.orgDeleteOrMoveAllowed(false, 5, 6), false);
    assert.equal(acl.orgDeleteOrMoveAllowed(false, null, 6), false);
  });
});

describe("M14 archived project read-only", () => {
  it("blocks members, viewers, and admins from editing an archived project", async () => {
    const { projects } = await services;
    useQueue([[{ role: "member" }], [{ status: "archived" }]]);
    await assert.rejects(() => projects.assertCanEditContent(member, 4), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.code, "conflict");
      return true;
    });

    useQueue([[{ role: "viewer" }]]);
    await assert.rejects(() => projects.assertCanEditContent(member, 4), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.code, "forbidden");
      return true;
    });

    useQueue([[{ status: "archived" }]]);
    await assert.rejects(() => projects.assertCanEditContent(admin, 4), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.code, "conflict");
      return true;
    });
  });

  it("hides projects outside a key allow-list and allows an active project", async () => {
    const { projects } = await services;
    useQueue([]);
    await assert.rejects(() => projects.assertCanEditContent(scoped("full", [1]), 4), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.code, "not_found");
      assert.deepEqual(ops(), []);
      return true;
    });

    useQueue([[{ role: "member" }], [{ status: "active" }]]);
    await projects.assertCanEditContent(member, 4);
    assert.deepEqual(ops(), ["select", "select"]);
  });

  it("blocks update and delete of custom fields on archived projects, including admins", async () => {
    const { fields } = await services;
    useQueue([[{ id: 3, projectId: 9, type: "text" }], [{ status: "archived" }], ["sentinel"]]);
    await assert.rejects(() => fields.updateCustomField(admin, 3, {}), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.code, "conflict");
      return true;
    });
    assert.deepEqual(ops(), ["select", "select"]);
    assert.equal(g.__m14Queue?.length, 1);

    useQueue([[{ projectId: 9 }], [{ status: "archived" }]]);
    await assert.rejects(() => fields.deleteCustomField(admin, 3), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.code, "conflict");
      return true;
    });
    assert.deepEqual(ops(), ["select", "select"]);

    useQueue([[]]);
    await assert.rejects(() => fields.deleteCustomField(admin, 404), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.code, "not_found");
      return true;
    });

    useQueue([[{ id: 3, projectId: null, type: "text" }], [], []]);
    await fields.updateCustomField(admin, 3, { name: "Renamed" });
    assert.deepEqual(ops(), ["select", "update", "select"]);
  });
});

describe("M14 direct messages and read-only writes", () => {
  it("rejects project-scoped keys before any message query", async () => {
    const { messages } = await services;
    const actor = scoped("full", [1]);
    useQueue([]);
    await assert.rejects(() => messages.listConversations(actor), (err: unknown) => err instanceof ApiError && err.code === "forbidden");
    await assert.rejects(() => messages.getThread(actor, 2), (err: unknown) => err instanceof ApiError && err.code === "forbidden");
    await assert.rejects(
      () => messages.sendMessage(actor, { toUserId: 2, body: "hello" }),
      (err: unknown) => err instanceof ApiError && err.code === "forbidden",
    );
    assert.deepEqual(ops(), []);
  });

  it("does not stamp readAt when a read-only key opens a thread", async () => {
    const { messages } = await services;
    const user = { id: 2, username: "ada", displayName: "Ada", avatarColor: null };
    const row = { id: 5, body: "hi", createdAt: new Date("2026-11-29T00:00:00Z"), fromUserId: 2, toUserId: 7, readAt: null };
    useQueue([[user], [row]]);
    const thread = await messages.getThread(scoped("read_only", null), 2, { limit: 20 });
    assert.equal(thread.messages.length, 1);
    assert.deepEqual(ops(), ["select", "select"]);

    useQueue([[user], [row], []]);
    const standard = { ...member, viaApiKey: true, apiKeyScope: { mode: "standard" as const, allowedProjectIds: null } } as unknown as Actor;
    await messages.getThread(standard, 2, { limit: 20 });
    assert.deepEqual(ops(), ["select", "select", "update"]);
  });
});

describe("M14 upload limits, ILIKE escaping, and revision snapshots", () => {
  it("rejects malformed or oversized Content-Length and aborts an oversized chunked body", async () => {
    const { http } = await services;
    const cases = ["abc", "-1", "1.5", "10, 10", "", "99999999999999999"];
    for (const raw of cases) {
      await assert.rejects(() => http.readLimitedFormData(requestOf({ "content-length": raw }, null), 1024, 0), (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.code, "bad_request");
        return true;
      });
    }
    await assert.rejects(() => http.readLimitedFormData(requestOf({ "content-length": "5000" }, null), 100, 0), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.code, "payload_too_large");
      assert.equal(err.status, 413);
      assert.deepEqual(err.details, { code: "too_large" });
      return true;
    });

    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(32));
      },
      cancel() {
        cancelled = true;
      },
    });
    await assert.rejects(() => http.readLimitedFormData(requestOf({}, body), 8, 0), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.code, "payload_too_large");
      return true;
    });
    assert.equal(cancelled, true);
  });

  it("parses a multipart body that sits on the exact byte ceiling", async () => {
    const { http } = await services;
    const boundary = "----m14boundary";
    const bytes = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\nContent-Type: text/plain\r\n\r\nhi\r\n--${boundary}--\r\n`,
    );
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    const form = await http.readLimitedFormData(
      requestOf({ "content-type": `multipart/form-data; boundary=${boundary}`, "content-length": String(bytes.length) }, body),
      bytes.length,
      0,
    );
    const file = form.get("file");
    assert.ok(file instanceof File);
    assert.equal(await file.text(), "hi");
  });

  it("escapes ILIKE wildcards and backslashes", async () => {
    const { common } = await services;
    assert.equal(common.escapeLike(String.raw`100%_a\b`), String.raw`100\%\_a\\b`);
    assert.equal(common.escapeLike("plain"), "plain");
  });

  it("decides revision snapshots from the locked row, not a stale pre-lock copy", () => {
    const current = { title: "A", content: { type: "doc" }, revision: "1" };
    assert.equal(shouldSnapshotDoc({}, current), false);
    assert.equal(shouldSnapshotDoc({ title: "A" }, current), false);
    assert.equal(shouldSnapshotDoc({ title: "B" }, current), true);
    assert.equal(shouldSnapshotDoc({ content: { type: "doc" } }, current), false);
    assert.equal(shouldSnapshotDoc({ content: { type: "doc", text: "x" } }, current), true);
    assert.equal(shouldSnapshotDoc({ revision: "2" }, current), true);
    const docs = readFileSync("src/server/services/docs.ts", "utf8");
    const start = docs.indexOf("export async function updateDoc");
    const next = docs.indexOf("\nexport ", start + 20);
    const body = docs.slice(start, next);
    const lockAt = body.indexOf('.for("update")');
    const snapAt = body.indexOf("shouldSnapshotDoc(patch, locked)");
    assert.ok(lockAt > 0 && snapAt > lockAt);
    const appendAt = docs.indexOf("export async function appendDoc");
    const appendNext = docs.indexOf("\nexport ", appendAt + 20);
    const append = docs.slice(appendAt, appendNext);
    assert.match(append, /db\.transaction/);
    assert.match(append, /\.for\("update"\)/);
  });
});

describe("M14 database and MCP error mapping", () => {
  it("maps unique and foreign-key failures through five cause hops", () => {
    const unique = mapDbError({ code: "23505" });
    const fk = mapDbError({ code: "23503" });
    assert.equal(unique?.code, "conflict");
    assert.equal(unique?.status, 409);
    assert.equal(fk?.code, "bad_request");
    assert.equal(fk?.status, 400);
    let nested: unknown = { code: "23505" };
    for (let i = 0; i < 4; i++) nested = { cause: nested };
    assert.equal(mapDbError(nested)?.status, 409);
    let tooDeep: unknown = { code: "23505" };
    for (let i = 0; i < 5; i++) tooDeep = { cause: tooDeep };
    assert.equal(mapDbError(tooDeep), null);
    assert.equal(mapDbError(new Error("nope")), null);
    const sqlText = readFileSync("drizzle/0008_m1_hardening.sql", "utf8");
    assert.match(sqlText, /CREATE UNIQUE INDEX "doc_revisions_doc_version_idx" ON "doc_revisions"/);
  });

  it("returns HTTP 500 for an actor lookup failure and 401 when the caller is not an API key", async () => {
    const { mcp } = await services;
    delete g.__m14GetActor;
    const down = await mcp.POST(new Request("https://engdeck.example/api/mcp", { method: "POST", body: "{}" }));
    assert.equal(down.status, 500);
    const downBody = (await down.json()) as { error: { code: number; message: string } };
    assert.equal(downBody.error.code, -32603);
    assert.equal(downBody.error.message, "Internal server error");

    g.__m14GetActor = async () => ({ viaApiKey: false });
    const missing = await mcp.POST(new Request("https://engdeck.example/api/mcp", { method: "POST", body: "{}" }));
    assert.equal(missing.status, 401);
    const missingBody = (await missing.json()) as { error: { code: number } };
    assert.equal(missingBody.error.code, -32001);
    delete g.__m14GetActor;
  });
});

describe("M14 MCP stdio bridge", () => {
  async function listen(handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) {
    const server = createServer(handler);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("expected a tcp port");
    return { server, url: `http://127.0.0.1:${address.port}` };
  }

  function bridge(url: string, timeoutMs = 2000) {
    return spawn(process.execPath, ["mcp-bridge/engdeck-mcp.mjs"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        ENGDECK_URL: url,
        ENGDECK_API_KEY: "m14-test-key",
        ENGDECK_MCP_TIMEOUT_MS: String(timeoutMs),
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
  }

  async function send(child: ChildProcessWithoutNullStreams, line: string, waitMs: number) {
    let buf = "";
    const onData = (chunk: Buffer) => {
      buf += chunk.toString("utf8");
    };
    child.stdout.on("data", onData);
    child.stdin.write(`${line}\n`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    child.stdout.off("data", onData);
    return buf;
  }

  async function stop(child: ChildProcessWithoutNullStreams, server?: Server) {
    child.kill();
    if (server) {
      server.close();
      await once(server, "close").catch(() => undefined);
    }
  }

  it("preserves id 0 and id null, and stays silent for notifications", async () => {
    const { server, url } = await listen((_req, res) => {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end("upstream");
    });
    const child = bridge(url);
    try {
      const zero = await send(child, JSON.stringify({ jsonrpc: "2.0", id: 0, method: "ping" }), 400);
      const parsed = JSON.parse(zero) as { id: number; error: { code: number; message: string } };
      assert.equal(parsed.id, 0);
      assert.equal(parsed.error.code, -32000);
      assert.match(parsed.error.message, /HTTP 500/);

      const silent = await send(child, JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }), 250);
      assert.equal(silent, "");

      const nulled = await send(child, JSON.stringify({ jsonrpc: "2.0", id: null, method: "ping" }), 400);
      const nullParsed = JSON.parse(nulled) as { id: null; error: { code: number } };
      assert.equal(nullParsed.id, null);
      assert.equal(nullParsed.error.code, -32000);
    } finally {
      await stop(child, server);
    }
  });

  it("returns a parse error for invalid JSON and a matching id on network failure", async () => {
    const child = bridge("http://127.0.0.1:1", 300);
    try {
      const bad = await send(child, "{", 300);
      const parsed = JSON.parse(bad) as { id: null; error: { code: number } };
      assert.equal(parsed.id, null);
      assert.equal(parsed.error.code, -32700);
      const down = await send(child, JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" }), 700);
      const failure = JSON.parse(down) as { id: number; error: { code: number; message: string } };
      assert.equal(failure.id, 7);
      assert.equal(failure.error.code, -32000);
      assert.match(failure.error.message, /Network error|timed out/);
    } finally {
      await stop(child);
    }
  });

  it("forwards a successful JSON-RPC response unchanged", async () => {
    const { server, url } = await listen((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: 4, result: { ok: true } }));
    });
    const child = bridge(url);
    try {
      const out = await send(child, JSON.stringify({ jsonrpc: "2.0", id: 4, method: "ping" }), 400);
      const parsed = JSON.parse(out) as { id: number; result: { ok: boolean } };
      assert.equal(parsed.id, 4);
      assert.equal(parsed.result.ok, true);
    } finally {
      await stop(child, server);
    }
  });
});
