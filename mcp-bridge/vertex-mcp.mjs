#!/usr/bin/env node
/**
 * Vertex MCP Bridge — stdio JSON-RPC proxy to the Vertex HTTP MCP endpoint.
 *
 * Cursor (and other MCP clients) speak MCP over stdio. Vertex exposes the same
 * protocol over HTTP at /api/mcp. This tiny bridge translates between them.
 *
 * Usage (stdio-only MCP clients):
 *   {
 *     "mcpServers": {
 *       "vertex": {
 *         "command": "node",
 *         "args": ["/path/to/mcp-bridge/vertex-mcp.mjs"],
 *         "env": {
 *           "VERTEX_URL": "https://your-app.vercel.app",
 *           "VERTEX_API_KEY": "<API key from Vertex>"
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
const VERTEX_URL = (arg("--url") || process.env.VERTEX_URL || process.env.TRAIL_URL || process.env.PROJECTY_URL || "http://localhost:3000").replace(/\/$/, "");
const VERTEX_API_KEY = arg("--key") || process.env.VERTEX_API_KEY || process.env.TRAIL_API_KEY || process.env.PROJECTY_API_KEY || process.env.VERTEX_TOKEN || "";

if (!VERTEX_API_KEY) {
  console.error("[vertex-mcp] VERTEX_API_KEY is required");
  process.exit(1);
}

const endpoint = `${VERTEX_URL}/api/mcp`;
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

async function forward(line) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${VERTEX_API_KEY}`,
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
    console.error("[vertex-mcp] forward error:", err);
  });
});
