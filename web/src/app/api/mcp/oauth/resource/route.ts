import { resourceMetadata } from "@/lib/mcp/oauth";

// OAuth protected resource metadata (RFC 9728) for /mcp/owner; served at /.well-known/oauth-protected-resource
// (and .../mcp/owner) through next.config.ts rewrites.
export const dynamic = "force-dynamic";
const H = { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" };
export const GET = (req: Request) => Response.json(resourceMetadata(req), { headers: H });
export const OPTIONS = () => new Response(null, { status: 204, headers: H });
