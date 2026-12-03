#!/usr/bin/env node
/**
 * EngDeck MCP Bridge — stdio JSON-RPC proxy to the EngDeck HTTP MCP endpoint.
 *
 * Cursor (and other MCP clients) speak MCP over stdio. EngDeck exposes the same
 * protocol over HTTP at /api/mcp. This tiny bridge translates between them.
 *
 * Usage (stdio-only MCP clients):
 *   {
 *     "mcpServers": {
 *       "engdeck": {
 *         "command": "node",
 *         "args": ["/path/to/engdeck/mcp-bridge/engdeck-mcp.mjs"],
 *         "env": {
 *           "ENGDECK_URL": "https://your-app.vercel.app",
 *           "ENGDECK_API_KEY": "<API key from EngDeck>",
 *           "ENGDECK_MCP_TOOLSETS": "core,tasks,follow_ups"
 *         }
 *       }
 *     }
 *   }
 */

import { createInterface } from "node:readline";

const arg = (name) => {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
};
const ENGDECK_URL = (
  arg("--url") ||
  process.env.ENGDECK_URL ||
  process.env.VERTEX_URL ||
  process.env.TRAIL_URL ||
  process.env.PROJECTY_URL ||
  "http://localhost:3000"
).replace(/\/$/, "");
const ENGDECK_API_KEY =
  arg("--key") ||
  process.env.ENGDECK_API_KEY ||
  process.env.VERTEX_API_KEY ||
  process.env.TRAIL_API_KEY ||
  process.env.PROJECTY_API_KEY ||
  process.env.VERTEX_TOKEN ||
  "";
const ENGDECK_MCP_TOOLSETS = (arg("--toolsets") || process.env.ENGDECK_MCP_TOOLSETS || "").trim();

if (!ENGDECK_API_KEY) {
  console.error("[engdeck-mcp] ENGDECK_API_KEY is required");
  process.exit(1);
}

const TIMEOUT_MS = Number(process.env.ENGDECK_MCP_TIMEOUT_MS) || 30_000;
const endpointUrl = new URL(`${ENGDECK_URL}/api/mcp`);
if (ENGDECK_MCP_TOOLSETS) {
  endpointUrl.searchParams.set("toolsets", ENGDECK_MCP_TOOLSETS);
}
const endpoint = endpointUrl.toString();
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

function collectRequestIds(parsed) {
  if (Array.isArray(parsed)) {
    return parsed
      .filter((item) => item !== null && typeof item === "object" && Object.hasOwn(item, "id") && item.id !== undefined)
      .map((item) => item.id);
  }
  if (parsed !== null && typeof parsed === "object" && Object.hasOwn(parsed, "id") && parsed.id !== undefined) {
    return [parsed.id];
  }
  return [];
}

function writeJsonRpcErrors(ids, code, message) {
  for (const id of ids) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: { code, message },
      }) + "\n",
    );
  }
}

async function forward(line) {
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid JSON" },
      }) + "\n",
    );
    return;
  }

  const requestIds = collectRequestIds(parsed);

  let res;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${ENGDECK_API_KEY}`,
        ...(ENGDECK_MCP_TOOLSETS ? { "X-EngDeck-Toolsets": ENGDECK_MCP_TOOLSETS } : {}),
      },
      body: line,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.error("[engdeck-mcp] forward error:", err);
    const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    const msg = isTimeout
      ? `Request timed out after ${TIMEOUT_MS}ms`
      : `Network error: ${err instanceof Error ? err.message : String(err)}`;
    writeJsonRpcErrors(requestIds, -32000, msg);
    return;
  }

  const text = await res.text();
  if (!res.ok) {
    writeJsonRpcErrors(requestIds, -32000, `HTTP ${res.status}: ${text.slice(0, 200)}`);
    return;
  }
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("text/event-stream")) {
    for (const block of text.split(/\r?\n\r?\n/)) {
      const dataLines = [];
      for (const rawLine of block.split(/\r?\n/)) {
        if (rawLine.startsWith("data:")) {
          dataLines.push(rawLine.slice(5).replace(/^ /, ""));
        }
      }
      const payload = dataLines.join("\n").trim();
      if (payload) {
        process.stdout.write(payload + "\n");
      }
    }
    return;
  }
  // HTTP transport may return a single object or newline-delimited objects.
  for (const chunk of text.split("\n").filter(Boolean)) {
    process.stdout.write(chunk.endsWith("\n") ? chunk : chunk + "\n");
  }
}

rl.on("line", (line) => {
  if (!line.trim()) return;
  forward(line).catch((err) => {
    console.error("[engdeck-mcp] unexpected error:", err);
  });
});
