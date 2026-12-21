import { bearerAccount } from "@/lib/mcp/oauth";
import { ownerTools } from "@/lib/mcp/owner";
import { getNotAllowed, INSTRUCTIONS, noStore, options, PUBLIC_TOOLS, serve } from "@/lib/mcp/server";

// The owner's MCP server: the public tools plus the owner's own games and hidden augment numbers (lib/mcp/owner.ts).
// Needs an OAuth access token only the signed-in site owner can approve (lib/mcp/oauth.ts); without one it answers
// 401 and points the assistant at the sign-in metadata, as the MCP authorization spec asks.
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const account = await bearerAccount(req);
  if (!account) {
    const meta = `${new URL(req.url).origin}/.well-known/oauth-protected-resource/mcp/owner`;
    return Response.json(
      { error: "invalid_token", error_description: "Sign in as the DeepARAM owner." },
      { status: 401, headers: { ...noStore, "WWW-Authenticate": `Bearer resource_metadata="${meta}", scope="owner:read"` } },
    );
  }
  return serve(req, [...PUBLIC_TOOLS, ...(await ownerTools(account))], `${INSTRUCTIONS} This connection is the site owner's own: the my_* tools read their saved games, and augment_numbers gives owner-only augment numbers.`);
}
export const GET = getNotAllowed;
export const OPTIONS = options;
