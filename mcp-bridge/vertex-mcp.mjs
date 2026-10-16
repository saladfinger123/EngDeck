#!/usr/bin/env node
// Bridges an MCP client speaking stdio (newline-delimited JSON-RPC) to Vertex's
// Streamable HTTP endpoint. No dependencies; Node 18+.
//
//   VERTEX_URL=https://vertex.example.com VERTEX_API_KEY=pj_... npx -y /path/to/mcp-bridge
//   node vertex-mcp.mjs --url https://vertex.example.com --key pj_...
//
// TRAIL_URL / TRAIL_API_KEY and PROJECTY_URL / PROJECTY_API_KEY are accepted as
// aliases for older configs.
import { createInterface } from "node:readline";

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const base =
  arg("url") ?? process.env.VERTEX_URL ?? process.env.TRAIL_URL ?? process.env.PROJECTY_URL;
const key =
  arg("key") ?? process.env.VERTEX_API_KEY ?? process.env.TRAIL_API_KEY ?? process.env.PROJECTY_API_KEY;
if (!base || !key) {
  process.stderr.write("vertex-mcp: set VERTEX_URL and VERTEX_API_KEY (or pass --url and --key)\n");
  process.exit(1);
}
const endpoint = new URL(base.replace(/\/+$/, "").endsWith("/api/mcp") ? base : `${base.replace(/\/+$/, "")}/api/mcp`);
const log = (...m) => process.stderr.write(`vertex-mcp: ${m.join(" ")}\n`);

let sessionId;
let protocolVersion;
const write = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");

function fail(msg, code, message) {
  if (msg && msg.id !== undefined && msg.method) write({ jsonrpc: "2.0", id: msg.id, error: { code, message } });
}

async function forward(msg) {
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: `Bearer ${key}`,
  };
  if (sessionId) headers["mcp-session-id"] = sessionId;
  if (protocolVersion) headers["mcp-protocol-version"] = protocolVersion;

  let res;
  try {
    res = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(msg) });
  } catch (err) {
    log(`request failed: ${err.message}`);
    return fail(msg, -32000, `Cannot reach ${endpoint.origin}: ${err.message}`);
  }
  const sid = res.headers.get("mcp-session-id");
  if (sid) sessionId = sid;
  if (res.status === 202 || res.status === 204) return;

  const type = res.headers.get("content-type") ?? "";
  const text = await res.text();
  if (type.includes("text/event-stream")) {
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (data) emit(JSON.parse(data));
    }
    return;
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    log(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    return fail(msg, -32000, `HTTP ${res.status} from Vertex`);
  }
  if (!res.ok && !body.jsonrpc) return fail(msg, -32000, body?.error?.message ?? `HTTP ${res.status}`);
  // Server-level errors are sent with id null; tie them to the request.
  if (body.error && body.id === null && msg.id !== undefined) body.id = msg.id;
  emit(body);
}

function emit(body) {
  for (const m of Array.isArray(body) ? body : [body]) {
    if (m?.result?.protocolVersion) protocolVersion = m.result.protocolVersion;
    write(m);
  }
}

const pending = new Set();
const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  }
  const p = forward(msg).catch((err) => {
    log(err.stack ?? err.message);
    fail(msg, -32603, "Bridge error");
  });
  pending.add(p);
  p.finally(() => pending.delete(p));
});
rl.on("close", async () => {
  await Promise.allSettled([...pending]);
  process.exit(0);
});
log(`forwarding stdio to ${endpoint.href}`);
