import { exchangeCode, OAuthError, refresh } from "@/lib/mcp/oauth";

// OAuth token endpoint for /mcp/owner: authorization_code (with PKCE) and refresh_token grants, public clients.
export const dynamic = "force-dynamic";
const H = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", Pragma: "no-cache" };

async function params(req: Request): Promise<Record<string, unknown>> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) return ((await req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  return Object.fromEntries(new URLSearchParams(await req.text()));
}

export async function POST(req: Request) {
  const p = await params(req);
  try {
    if (p.grant_type === "authorization_code")
      return Response.json(await exchangeCode({ code: p.code, clientId: p.client_id, redirectUri: p.redirect_uri, verifier: p.code_verifier }), { headers: H });
    if (p.grant_type === "refresh_token") return Response.json(await refresh({ token: p.refresh_token, clientId: p.client_id }), { headers: H });
    throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  } catch (e) {
    if (e instanceof OAuthError) return Response.json({ error: e.code, error_description: e.message }, { status: e.status, headers: H });
    console.error("mcp token", e);
    return Response.json({ error: "server_error" }, { status: 500, headers: H });
  }
}
export const OPTIONS = () => new Response(null, { status: 204, headers: { ...H, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type" } });
