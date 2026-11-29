import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { NextResponse } from "next/server";
import { getActor } from "@/server/auth";
import { createMcpServer } from "@/server/mcp/server";

export const dynamic = "force-dynamic";

const SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

function withSecurityHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function rpcError(status: number, code: number, message: string, headers?: Record<string, string>) {
  return NextResponse.json(
    { jsonrpc: "2.0", error: { code, message }, id: null },
    { status, headers: { ...SECURITY_HEADERS, ...headers } },
  );
}

/** Stateless Streamable HTTP endpoint: one server + transport per request, authenticated by API key. */
export async function POST(req: Request) {
  let actor: Awaited<ReturnType<typeof getActor>>;
  try {
    actor = await getActor();
  } catch (err) {
    console.error("[mcp] auth failed", err);
    return rpcError(500, -32603, "Internal server error");
  }
  if (!actor?.viaApiKey) {
    return rpcError(401, -32001, "Missing or invalid API key. Send Authorization: Bearer <key> (create one under API Keys).", {
      "WWW-Authenticate": 'Bearer realm="engdeck"',
    });
  }
  const server = createMcpServer(actor);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return withSecurityHeaders(await transport.handleRequest(req));
  } finally {
    void server.close();
  }
}

const notAllowed = () => rpcError(405, -32000, "Method not allowed: this server is stateless, use POST.", { Allow: "POST" });
export const GET = notAllowed;
export const DELETE = notAllowed;
