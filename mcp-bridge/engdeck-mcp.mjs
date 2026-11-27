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
 *           "ENGDECK_API_KEY": "<API key from EngDeck>"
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

if (!ENGDECK_API_KEY) {
  console.error("[engdeck-mcp] ENGDECK_API_KEY is required");
  process.exit(1);
}

const endpoint = `${ENGDECK_URL}/api/mcp`;
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

async function forward(line) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${ENGDECK_API_KEY}`,
    },
    body: line,
  });
  const text = await res.text();
  if (!res.ok) {
    let id = null;
    try {
      id = JSON.parse(line)?.id ?? null;
    } catch {
      /* ignore */
    }
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: { code: -32000, message: `HTTP ${res.status}: ${text.slice(0, 200)}` },
      }) + "\n",
    );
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
    console.error("[engdeck-mcp] forward error:", err);
  });
});
