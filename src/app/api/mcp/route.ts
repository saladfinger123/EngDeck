import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { NextResponse } from "next/server";
import { getActor } from "@/server/auth";
import { createMcpServer } from "@/server/mcp/server";

export const dynamic = "force-dynamic";

function rpcError(status: number, code: number, message: string, headers?: Record<string, string>) {
  return NextResponse.json({ jsonrpc: "2.0", error: { code, message }, id: null }, { status, headers });
}

/** Stateless Streamable HTTP endpoint: one server + transport per request, authenticated by API key. */
export async function POST(req: Request) {
  const actor = await getActor().catch(() => null);
  if (!actor?.viaApiKey) {
    return rpcError(401, -32001, "Missing or invalid API key. Send Authorization: Bearer <key> (create one under API Keys).", {
      "WWW-Authenticate": 'Bearer realm="vertex"',
    });
  }
  const server = createMcpServer(actor);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    void server.close();
  }
}

const notAllowed = () => rpcError(405, -32000, "Method not allowed: this server is stateless, use POST.", { Allow: "POST" });
export const GET = notAllowed;
export const DELETE = notAllowed;
