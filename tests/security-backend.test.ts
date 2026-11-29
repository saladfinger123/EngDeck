import assert from "node:assert/strict";
import dnsPromises from "node:dns/promises";
import { createRequire, register } from "node:module";
import { afterEach, before, describe, it, mock } from "node:test";
import { pathToFileURL } from "node:url";
import type * as UrlGuardMod from "../src/server/webhooks/url-guard";
import type * as RateLimitMod from "../src/server/login-rate-limit";
import type * as AttachmentsMod from "../src/server/services/attachments";

let urlGuard: typeof UrlGuardMod;
let rateLimit: typeof RateLimitMod;
let attachments: typeof AttachmentsMod;

before(async () => {
  process.env.NEXT_PHASE ??= "phase-production-build";

  // Under tsx, stub `server-only` in CJS require cache so server services can load in unit tests.
  const req = createRequire(import.meta.url);
  try {
    const serverOnlyPath = req.resolve("server-only");
    if (!req.cache[serverOnlyPath]) {
      req.cache[serverOnlyPath] = {
        id: serverOnlyPath,
        filename: serverOnlyPath,
        loaded: true,
        exports: {},
      } as NodeJS.Module;
    }
  } catch {
    // Ignore if resolve fails
  }

  try {
    urlGuard = await import("../src/server/webhooks/url-guard");
    rateLimit = await import("../src/server/login-rate-limit");
    attachments = await import("../src/server/services/attachments");
  } catch {
    // Under bare `node --experimental-strip-types --test`, register an ESM resolve hook for
    // extensionless TS imports and non-pure service dependencies of attachments.ts.
    const rootUrl = pathToFileURL(process.cwd() + "/").href;
    const hook = `
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const rootDir = fileURLToPath(${JSON.stringify(rootUrl)});
const noop = "data:text/javascript,export default {}; export const db = {}; export const schema = {}; export const isAdmin = () => false; export const isProjectScopedKey = () => false; export const assertCanEditContent = async () => {}; export const forbidden = () => new Error(); export const notFound = () => new Error(); export const deleteObject = async () => {}; export const getObject = async () => ({}); export const putObject = async () => ''; export const logChange = async () => {}; export const userSummaryColumns = {}; export const memberRole = async () => 'member'; export const taskIdFor = async () => ({ id: 1, projectId: 1 }); export const desc = () => {}; export const eq = () => {};";
const apiErrorMod = "data:text/javascript,export class ApiError extends Error { constructor(code, message, details) { super(message ?? code); this.code = code; this.details = details; } } export const forbidden = (m) => new ApiError('forbidden', m); export const notFound = (w) => new ApiError('not_found', w);";

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only" || specifier === "drizzle-orm" || specifier === "@/db") {
    return { shortCircuit: true, url: noop };
  }
  if (specifier === "../src/server/webhooks/url-guard") {
    return { shortCircuit: true, url: pathToFileURL(path.join(rootDir, "src/server/webhooks/url-guard.ts")).href };
  }
  if (specifier === "../src/server/login-rate-limit") {
    return { shortCircuit: true, url: pathToFileURL(path.join(rootDir, "src/server/login-rate-limit.ts")).href };
  }
  if (specifier === "../src/server/services/attachments") {
    return { shortCircuit: true, url: pathToFileURL(path.join(rootDir, "src/server/services/attachments.ts")).href };
  }
  if (context.parentURL?.endsWith("/src/server/services/attachments.ts")) {
    if (specifier === "../errors") {
      return { shortCircuit: true, url: apiErrorMod };
    }
    if (specifier.startsWith(".")) {
      return { shortCircuit: true, url: noop };
    }
  }
  return nextResolve(specifier, context);
}
`;
    register(`data:text/javascript,${encodeURIComponent(hook)}`);
    urlGuard = await import("../src/server/webhooks/url-guard");
    rateLimit = await import("../src/server/login-rate-limit");
    attachments = await import("../src/server/services/attachments");
  }
});

describe("webhook url-guard SSRF rules", () => {
  const prevAllow = process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS;

  afterEach(() => {
    mock.restoreAll();
    if (prevAllow === undefined) {
      delete process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS;
    } else {
      process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS = prevAllow;
    }
  });

  it("detects private, loopback, CGNAT, link-local, multicast, and reserved IPv4 addresses", () => {
    const blocked = [
      "0.0.0.0",
      "0.1.2.3",
      "10.0.0.1",
      "10.255.255.254",
      "100.64.0.1",
      "100.127.255.254",
      "127.0.0.1",
      "127.255.255.254",
      "169.254.169.254",
      "169.254.0.1",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.1",
      "224.0.0.1",
      "239.255.255.255",
      "198.18.0.1",
      "198.19.255.254",
      "240.0.0.1",
      "255.255.255.255",
    ];
    for (const ip of blocked) {
      assert.equal(urlGuard.isPrivateIp(ip), true, `Expected ${ip} to be private`);
    }

    const allowed = ["8.8.8.8", "1.1.1.1", "93.184.216.34", "100.63.255.255", "100.128.0.1", "172.15.255.255", "172.32.0.1"];
    for (const ip of allowed) {
      assert.equal(urlGuard.isPrivateIp(ip), false, `Expected ${ip} to be public`);
    }
  });

  it("detects private and IPv4-mapped IPv6 addresses", () => {
    const blocked = [
      "::",
      "::1",
      "[::1]",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "fe80::1%eth0",
      "febf::ffff",
      "ff02::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:7f00:0001",
      "::ffff:169.254.169.254",
      "::ffff:a9fe:a9fe",
      "::ffff:10.0.0.1",
      "::ffff:192.168.1.1",
      "::127.0.0.1",
      "::7f00:1",
      "64:ff9b::127.0.0.1",
      "64:ff9b:1::1",
      "2002:7f00:0001::1",
      "2001:0:4136:e378:8000:63bf:3f57:fefd",
    ];
    for (const ip of blocked) {
      assert.equal(urlGuard.isPrivateIp(ip), true, `Expected ${ip} to be private`);
    }

    const allowed = ["2606:4700:4700::1111", "2001:4860:4860::8888", "::ffff:8.8.8.8", "::ffff:0808:0808", "example.com"];
    for (const ip of allowed) {
      assert.equal(urlGuard.isPrivateIp(ip), false, `Expected ${ip} not to be private`);
    }
  });

  it("validates webhook URL syntax and blocks localhost, metadata, userinfo, and literal private IPs", () => {
    delete process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS;

    assert.equal(urlGuard.isWebhookUrlSyntaxAllowed("https://hooks.example.com/engdeck"), true);
    assert.equal(urlGuard.isWebhookUrlSyntaxAllowed("http://[2606:4700:4700::1111]/hook"), true);

    const rejected = [
      "ftp://example.com/hook",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "https://user:pass@example.com/hook",
      "https://user@example.com/hook",
      "http://localhost/hook",
      "http://localhost:3000/hook",
      "http://api.localhost/hook",
      "http://localhost./hook",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://sub.metadata.google.internal/",
      "http://127.0.0.1:8080/hook",
      "http://0177.0.0.1/hook",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]:8080/hook",
      "http://[::ffff:127.0.0.1]/hook",
      "http://[::ffff:7f00:1]/hook",
      "not-a-url",
    ];
    for (const raw of rejected) {
      assert.equal(urlGuard.isWebhookUrlSyntaxAllowed(raw), false, `Expected ${raw} to be rejected`);
    }
  });

  it("respects WEBHOOK_ALLOW_PRIVATE_HOSTS allowlist and wildcard", () => {
    process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS = "127.0.0.1, localhost";
    assert.equal(urlGuard.isPrivateHostAllowed("localhost"), true);
    assert.equal(urlGuard.isPrivateHostAllowed("127.0.0.1"), true);
    assert.equal(urlGuard.isPrivateHostAllowed("10.0.0.1"), false);
    assert.equal(urlGuard.isWebhookUrlSyntaxAllowed("http://localhost:3000/hook"), true);
    assert.equal(urlGuard.isWebhookUrlSyntaxAllowed("http://127.0.0.1:3000/hook"), true);
    assert.equal(urlGuard.isWebhookUrlSyntaxAllowed("http://10.0.0.1/hook"), false);

    process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS = "*";
    assert.equal(urlGuard.isPrivateHostAllowed("10.0.0.1"), true);
    assert.equal(urlGuard.isWebhookUrlSyntaxAllowed("http://10.0.0.1/hook"), true);
  });

  it("resolves safe public addresses and rejects private or empty DNS results", async () => {
    delete process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS;

    mock.method(dnsPromises, "lookup", async () => []);
    await assert.rejects(() => urlGuard.resolveSafeWebhookAddress("https://empty.example.com/hook"), /did not resolve/i);

    mock.restoreAll();
    mock.method(dnsPromises, "lookup", async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]);
    await assert.rejects(() => urlGuard.resolveSafeWebhookAddress("https://rebind.example.com/hook"), /disallowed private/i);

    mock.restoreAll();
    mock.method(dnsPromises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
    const v4 = await urlGuard.resolveSafeWebhookAddress("https://hooks.example.com/hook");
    assert.equal(v4.address, "93.184.216.34");
    assert.equal(v4.family, 4);
    assert.equal(v4.url.hostname, "hooks.example.com");

    mock.restoreAll();
    mock.method(dnsPromises, "lookup", async () => [{ address: "2606:4700:4700::1111", family: 6 }]);
    const v6 = await urlGuard.resolveSafeWebhookAddress("https://ipv6.example.com/hook");
    assert.equal(v6.address, "2606:4700:4700::1111");
    assert.equal(v6.family, 6);
  });
});

describe("login rate limiter", () => {
  it("blocks after 10 failures per ip:lowerUsername and resets on clearFailures", () => {
    const limiter = rateLimit.createLoginRateLimiter();
    const t0 = 1_000_000;

    for (let i = 0; i < 9; i++) {
      const res = limiter.recordFailure("1.2.3.4", i % 2 === 0 ? "Alice" : "alice", t0 + i * 100);
      assert.equal(res.allowed, true);
    }
    assert.equal(limiter.check("1.2.3.4", "ALICE", t0 + 1000).allowed, true);

    const tenth = limiter.recordFailure("1.2.3.4", "alice", t0 + 1000);
    assert.equal(tenth.allowed, false);
    assert.ok(tenth.retryAfterSeconds > 0);

    // Different username on same IP is still allowed (only 10/30 IP failures)
    assert.equal(limiter.check("1.2.3.4", "bob", t0 + 1000).allowed, true);
    // Same username on different IP is allowed
    assert.equal(limiter.check("5.6.7.8", "alice", t0 + 1000).allowed, true);

    // Clear resets user bucket
    limiter.clearFailures("1.2.3.4", "Alice");
    assert.equal(limiter.check("1.2.3.4", "alice", t0 + 1000).allowed, true);
  });

  it("blocks IP after 30 failures across usernames and expires after 15 minutes", () => {
    const limiter = rateLimit.createLoginRateLimiter();
    const t0 = 2_000_000;

    for (let i = 0; i < 30; i++) {
      limiter.recordFailure("9.9.9.9", `user${i}`, t0);
    }

    const blocked = limiter.check("9.9.9.9", "freshuser", t0 + 5_000);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 890);

    // After 15 minutes, window expires
    const afterWindow = limiter.check("9.9.9.9", "freshuser", t0 + 15 * 60 * 1000);
    assert.equal(afterWindow.allowed, true);
    assert.equal(afterWindow.retryAfterSeconds, 0);
  });

  it("bounds internal map size to at most 5000 entries", () => {
    const limiter = rateLimit.createLoginRateLimiter();
    const t0 = 3_000_000;

    for (let i = 0; i < 3000; i++) {
      limiter.recordFailure(`10.0.${Math.floor(i / 256)}.${i % 256}`, `user${i}`, t0);
    }
    assert.ok(limiter.size <= 5000, `Expected size <= 5000, got ${limiter.size}`);
  });
});

describe("attachment base64 pre-check", () => {
  const prevMaxMb = process.env.ATTACHMENT_MAX_MB;

  afterEach(() => {
    mock.restoreAll();
    if (prevMaxMb === undefined) delete process.env.ATTACHMENT_MAX_MB;
    else process.env.ATTACHMENT_MAX_MB = prevMaxMb;
  });

  it("estimates base64 byte sizes accurately including padding and whitespace", () => {
    assert.equal(attachments.estimateBase64Bytes(""), 0);
    assert.equal(attachments.estimateBase64Bytes("  \n\r\t "), 0);

    const samples = ["", "a", "ab", "abc", "Hello", "Hello!", "Hello, EngDeck!"];
    for (const s of samples) {
      const b64 = Buffer.from(s, "utf8").toString("base64");
      assert.equal(attachments.estimateBase64Bytes(b64), Buffer.byteLength(s, "utf8"));
    }

    const multiline = "SGVs\nbG8s\r\nIFZl\tdGV4IQ==";
    assert.equal(attachments.estimateBase64Bytes(multiline), Buffer.from(multiline, "base64").byteLength);
  });

  it("rejects empty and oversized base64 payloads before calling Buffer.from and decodes valid payloads", async () => {
    assert.throws(() => attachments.fileFromBase64("empty.txt", ""), /empty/i);
    assert.throws(() => attachments.fileFromBase64("empty.txt", "   \n "), /empty/i);

    process.env.ATTACHMENT_MAX_MB = "1"; // 1 MiB
    const oversizedChars = Math.ceil(((1024 * 1024 + 16) * 4) / 3);
    const oversizedB64 = "A".repeat(oversizedChars);

    const bufferFromSpy = mock.method(Buffer, "from");
    assert.throws(() => attachments.fileFromBase64("huge.bin", oversizedB64), /at most/i);
    assert.equal(bufferFromSpy.mock.callCount(), 0, "Buffer.from must not be called for oversized base64");
    mock.restoreAll();

    const validB64 = Buffer.from("hello attachment", "utf8").toString("base64");
    const file = attachments.fileFromBase64("../dir/note.txt", validB64, "text/plain");
    assert.equal(file.name, ".._dir_note.txt");
    assert.equal(file.type, "text/plain");
    assert.equal(file.size, 16);
    assert.equal(await file.text(), "hello attachment");
  });
});
