import { authServerMetadata } from "@/lib/mcp/oauth";

// OAuth authorization server metadata (RFC 8414) for the owner's MCP server; served at
// /.well-known/oauth-authorization-server (next.config.ts rewrites).
export const dynamic = "force-dynamic";
const H = { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" };
export const GET = (req: Request) => Response.json(authServerMetadata(req), { headers: H });
export const OPTIONS = () => new Response(null, { status: 204, headers: H });
