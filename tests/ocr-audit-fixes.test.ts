import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { register } from "node:module";
import { before, describe, it } from "node:test";
import type * as ApiKeyScopeMod from "../src/server/api-key-scope";
import type * as AuthMod from "../src/server/auth";
import type * as ErrorsMod from "../src/server/errors";
import type * as HttpMod from "../src/server/http";
import type * as RateLimitMod from "../src/server/login-rate-limit";
import type * as DefineMod from "../src/server/mcp/define";
import type * as RichTextMod from "../src/server/services/rich-text";
import type * as UrlGuardMod from "../src/server/webhooks/url-guard";

let apiKeyScope: typeof ApiKeyScopeMod;
let auth: typeof AuthMod;
let errors: typeof ErrorsMod;
let http: typeof HttpMod;
let rateLimit: typeof RateLimitMod;
let mcpDefine: typeof DefineMod;
let richText: typeof RichTextMod;
let urlGuard: typeof UrlGuardMod;

before(async () => {
  register("./m14-loader.mjs", import.meta.url);
  apiKeyScope = await import("@/server/api-key-scope");
  auth = await import("@/server/auth");
  errors = await import("@/server/errors");
  http = await import("@/server/http");
  rateLimit = await import("@/server/login-rate-limit");
  mcpDefine = await import("@/server/mcp/define");
  richText = await import("@/server/services/rich-text");
  urlGuard = await import("@/server/webhooks/url-guard");
});

describe("OCR audit fixes - API key scopes & admin elevation", () => {
  it("denies adminOnly MCP tools and isAdmin for project-scoped full keys", () => {
    const scopedFull: ApiKeyScopeMod.ApiKeyScope = { mode: "full", allowedProjectIds: [1] };
    assert.equal(apiKeyScope.isMcpToolAllowed({ adminOnly: true }, true, scopedFull), false);
    assert.equal(apiKeyScope.isMcpToolAllowed({ readOnly: true }, true, scopedFull), true);

    const actor = {
      user: { id: 1, role: "super_admin", username: "admin", name: "Admin", email: null, isActive: true, departmentId: null },
      viaApiKey: true,
      apiKeyScope: scopedFull,
    } as unknown as AuthMod.Actor;
    assert.equal(auth.isAdmin(actor), false);
  });

  it("enforces REST access matrix for project-scoped and standard keys", () => {
    const scopedFull: ApiKeyScopeMod.ApiKeyScope = { mode: "full", allowedProjectIds: [1] };
    assert.notEqual(apiKeyScope.checkRestApiKeyAccess("POST", "/api/v1/projects", scopedFull), null);
    assert.notEqual(apiKeyScope.checkRestApiKeyAccess("GET", "/api/v1/webhooks", scopedFull), null);
    assert.notEqual(apiKeyScope.checkRestApiKeyAccess("GET", "/api/v1/config/custom-fields", scopedFull), null);
    assert.notEqual(apiKeyScope.checkRestApiKeyAccess("POST", "/api/v1/users", scopedFull), null);

    const standard: ApiKeyScopeMod.ApiKeyScope = { mode: "standard", allowedProjectIds: null };
    assert.equal(apiKeyScope.checkRestApiKeyAccess("GET", "/api/v1/users", standard), null);
    assert.equal(apiKeyScope.checkRestApiKeyAccess("GET", "/api/v1/departments", standard), null);
    assert.notEqual(apiKeyScope.checkRestApiKeyAccess("POST", "/api/v1/users", standard), null);
    assert.notEqual(apiKeyScope.checkRestApiKeyAccess("GET", "/api/v1/webhooks", standard), null);
    assert.notEqual(apiKeyScope.checkRestApiKeyAccess("POST", "/api/v1/projects/PJ/archive", standard), null);
    assert.notEqual(apiKeyScope.checkRestApiKeyAccess("POST", "/api/v1/projects/PJ/restore", standard), null);
  });
});

describe("OCR audit fixes - rate limit, SSRF & parameter bounds", () => {
  it("isolates unknown IP failures by username so user A cannot lock out user B", () => {
    const limiter = rateLimit.createLoginRateLimiter();
    const now = 1_700_000_000_000;
    for (let i = 0; i < 35; i++) {
      limiter.recordFailure("unknown", "alice", now);
    }
    assert.equal(limiter.check("unknown", "alice", now).allowed, false);
    assert.equal(limiter.check("unknown", "bob", now).allowed, true);
  });

  it("blocks translated, deprecated site-local, and discard IPv6 addresses", () => {
    assert.equal(urlGuard.isPrivateIp("::ffff:0:127.0.0.1"), true);
    assert.equal(urlGuard.isPrivateIp("fec0::1"), true);
    assert.equal(urlGuard.isPrivateIp("100::1"), true);
    assert.equal(urlGuard.isPrivateIp("93.184.216.34"), false);
  });

  it("caps intParam at signed 32-bit integer ceiling", () => {
    assert.equal(http.intParam("2147483647", "id"), 2_147_483_647);
    assert.throws(() => http.intParam("2147483648", "id"), (err: unknown) => err instanceof errors.ApiError && err.status === 400);
    assert.throws(() => http.intParam("9999999999", "id"), (err: unknown) => err instanceof errors.ApiError && err.status === 400);
  });
});

describe("OCR audit fixes - TipTap sanitization & MCP Zod bounds", () => {
  it("strips malformed TipTap content/attrs and rejects excessive nesting depth", () => {
    const cleaned = richText.coerceTiptapContent({
      content: {
        type: "doc",
        content: [{ type: "paragraph", attrs: "bad-attrs", content: "not-an-array" }],
      },
    });
    assert.deepEqual(cleaned, { type: "doc", content: [{ type: "paragraph" }] });

    let deep: Record<string, unknown> = { type: "text", text: "leaf" };
    for (let i = 0; i < 66; i++) {
      deep = { type: "blockquote", content: [deep] };
    }
    assert.throws(
      () => richText.coerceTiptapContent({ content: { type: "doc", content: [deep] } }),
      (err: unknown) => err instanceof errors.ApiError && err.code === "validation_failed",
    );
  });

  it("validates calendar dates and 32-bit int ceiling in MCP schemas", () => {
    assert.equal(mcpDefine.date.safeParse("2026-02-28").success, true);
    assert.equal(mcpDefine.date.safeParse("2026-02-30").success, false);
    assert.equal(mcpDefine.ref.safeParse(2_147_483_647).success, true);
    assert.equal(mcpDefine.ref.safeParse("PJ-1").success, true);
    assert.equal(mcpDefine.ref.safeParse(2_147_483_648).success, false);
  });
});

describe("OCR audit fixes - MCP stdio bridge SSE framing", () => {
  async function listen(handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) {
    const server = createServer(handler);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("expected tcp port");
    return { server, url: `http://127.0.0.1:${addr.port}` };
  }

  function bridge(url: string) {
    return spawn(process.execPath, ["mcp-bridge/engdeck-mcp.mjs"], {
      cwd: process.cwd(),
      env: { ...process.env, ENGDECK_URL: url, ENGDECK_API_KEY: "ocr-test-key", ENGDECK_MCP_TIMEOUT_MS: "2000" },
      stdio: ["pipe", "pipe", "pipe"],
    });
  }

  async function stop(child: ChildProcessWithoutNullStreams, server: Server) {
    child.kill();
    server.close();
    await once(server, "close").catch(() => undefined);
  }

  it("extracts JSON-RPC data lines from text/event-stream responses", async () => {
    const { server, url } = await listen((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
      res.end('event: message\ndata: {"jsonrpc":"2.0","id":7,"result":{"ok":true}}\n\n');
    });
    const child = bridge(url);
    try {
      let out = "";
      child.stdout.on("data", (chunk: Buffer) => {
        out += chunk.toString("utf8");
      });
      child.stdin.write('{"jsonrpc":"2.0","id":7,"method":"ping"}\n');
      await new Promise((r) => setTimeout(r, 350));
      assert.deepEqual(JSON.parse(out.trim()), { jsonrpc: "2.0", id: 7, result: { ok: true } });
    } finally {
      await stop(child, server);
    }
  });
});
