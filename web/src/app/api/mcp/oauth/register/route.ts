import { okRedirect, registerClient } from "@/lib/mcp/oauth";

// Dynamic client registration (RFC 7591) for assistants connecting to /mcp/owner. Registering grants nothing by
// itself: the signed-in owner still has to approve each connection on /api/mcp/oauth/authorize.
export const dynamic = "force-dynamic";
const H = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
const fail = (description: string) => Response.json({ error: "invalid_client_metadata", error_description: description }, { status: 400, headers: H });

export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > 10_000) return fail("Too large.");
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text);
  } catch {
    return fail("Not JSON.");
  }
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (!uris.length || uris.length > 10 || !uris.every(okRedirect)) return fail("redirect_uris must be https (or http on localhost).");
  const name = typeof body.client_name === "string" ? body.client_name.replace(/[<>\p{C}]/gu, "").slice(0, 60) : "An MCP client";
  const c = await registerClient(name || "An MCP client", uris as string[]);
  return Response.json(
    {
      client_id: c.id,
      client_name: c.name,
      redirect_uris: c.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      client_id_issued_at: Math.floor(Date.now() / 1000),
    },
    { status: 201, headers: H },
  );
}
export const OPTIONS = () => new Response(null, { status: 204, headers: { ...H, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type" } });
