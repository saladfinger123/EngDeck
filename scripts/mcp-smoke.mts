// End-to-end check of /api/mcp with the official MCP client.
// Usage: ENGDECK_URL=http://localhost:4317 ENGDECK_API_KEY=pj_... pnpm mcp:smoke [PROJECT_KEY]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base =
  process.env.ENGDECK_URL ?? process.env.VERTEX_URL ?? process.env.TRAIL_URL ?? process.env.PROJECTY_URL ?? "http://localhost:4317";
const key = process.env.ENGDECK_API_KEY ?? process.env.VERTEX_API_KEY ?? process.env.TRAIL_API_KEY ?? process.env.PROJECTY_API_KEY;
if (!key) throw new Error("Set ENGDECK_API_KEY");

const client = new Client({ name: "engdeck-smoke", version: "1.0.0" });
await client.connect(
  new StreamableHTTPClientTransport(new URL("/api/mcp", base), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }),
);

async function call(name: string, args: Record<string, unknown> = {}) {
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as { type: string; text: string }[])[0]?.text ?? "";
  if (res.isError) throw new Error(`${name} failed: ${text}`);
  return JSON.parse(text);
}

const { tools } = await client.listTools();
console.log(`✓ ${tools.length} tools: ${tools.map((t) => t.name).join(", ")}`);

const me = await call("whoami");
console.log(`✓ whoami: ${me.displayName} (@${me.username}, ${me.role})`);

const projects = await call("list_projects");
const project = process.argv[2] ?? projects[0]?.key;
if (!project) throw new Error("No project available");
console.log(`✓ list_projects: ${projects.length} (using ${project})`);

const task = await call("create_task", {
  project,
  title: `MCP smoke test ${new Date().toISOString()}`,
  description: "Created by scripts/mcp-smoke.ts",
  priority: "high",
  assignee: "me",
});
console.log(`✓ create_task: ${task.key} (${task.status}, ${task.priority}, ${task.assignee})`);

const updated = await call("update_task", {
  task: task.key,
  status: "in_progress",
  dueDate: new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10),
});
console.log(`✓ update_task: ${updated.key} → ${updated.status}, due ${updated.dueDate}`);

await call("add_comment", { task: task.key, body: "Picked up by the agent." });
const history = await call("get_task_history", { task: task.key });
console.log(`✓ history: ${history.length} entries, viaAgent=${history.every((h: { viaAgent: boolean }) => h.viaAgent)}`);

const found = await call("search_tasks", { scope: "assigned", query: task.key });
console.log(`✓ search_tasks: found ${found.total}`);

const dash = await call("get_dashboard");
console.log(`✓ get_dashboard: ${JSON.stringify(dash.counts)}`);

await client.close();
