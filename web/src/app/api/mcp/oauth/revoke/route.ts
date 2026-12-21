import { revoke } from "@/lib/mcp/oauth";

// OAuth token revocation (RFC 7009): forgets an access or refresh token for /mcp/owner. Always answers 200.
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const p = Object.fromEntries(new URLSearchParams(await req.text()));
  await revoke(p.token).catch(() => undefined);
  return new Response(null, { status: 200, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
}
