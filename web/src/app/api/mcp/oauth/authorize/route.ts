import { currentAccount } from "@/lib/accounts";
import { getClient, issueCode, issuer, SCOPE, savePending, takePending, type AuthRequest } from "@/lib/mcp/oauth";

// The page where the signed-in site owner lets an assistant read their DeepARAM stats through /mcp/owner (OAuth
// authorization endpoint). GET checks the request and shows Allow / Deny; the form posts back only the id of the
// request saved for this owner's session, so another site can't approve on the owner's behalf.
export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const H = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'" };

function page(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · DeepARAM</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d1016;color:#e8eaf0;font:16px/1.5 system-ui,sans-serif}
main{max-width:420px;margin:24px;padding:28px;border-radius:14px;background:#171b24;box-shadow:0 8px 30px #0008}
h1{font-size:20px;margin:0 0 12px}p{margin:0 0 14px;color:#b8bdc9}ul{margin:0 0 18px;padding-left:20px;color:#b8bdc9}
.row{display:flex;gap:10px}button,a.btn{flex:1;padding:10px 14px;border-radius:9px;border:0;font:inherit;cursor:pointer;text-align:center;text-decoration:none}
.ok{background:#c89b3c;color:#111}.no{background:#2a303d;color:#e8eaf0}code{color:#e8eaf0}</style></head><body><main>${body}</main></body></html>`,
    { status, headers: H },
  );
}

const problem = (text: string, status = 400) => page("Can't connect", `<h1>Can't connect</h1><p>${esc(text)}</p>`, status);

function back(redirectUri: string, params: Record<string, string>) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  return new Response(null, { status: 303, headers: { Location: u.toString(), "Cache-Control": "no-store" } });
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const client = await getClient(q.get("client_id")).catch(() => null);
  const redirectUri = q.get("redirect_uri") ?? "";
  if (!client) return problem("This app isn't registered. Remove the connector and add it again.");
  if (!client.redirectUris.includes(redirectUri)) return problem("The app's return address doesn't match its registration.");
  const state = q.get("state") ?? "";
  if (state.length > 2000) return back(redirectUri, { error: "invalid_request", error_description: "state is too long." });
  // From here on, errors go back to the app.
  if (q.get("response_type") !== "code") return back(redirectUri, { error: "unsupported_response_type", state });
  const codeChallenge = q.get("code_challenge") ?? "";
  if (q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge))
    return back(redirectUri, { error: "invalid_request", error_description: "PKCE (S256) is required.", state });

  const account = await currentAccount().catch(() => null);
  if (!account?.owner) {
    const here = esc(req.url);
    return page(
      "Sign in first",
      `<h1>Sign in as the owner first</h1><p>Only the DeepARAM owner can connect their stats. Sign in on DeepARAM in this browser, then come back to this page.</p>
<div class="row"><a class="btn ok" href="/account" target="_blank" rel="noopener">Sign in</a><a class="btn no" href="${here}">I've signed in</a></div>`,
    );
  }

  const r: AuthRequest = { clientId: client.id, redirectUri, state, codeChallenge, scope: SCOPE, resource: q.get("resource") ?? "" };
  const id = await savePending(r, account.id);
  const host = new URL(redirectUri).host;
  return page(
    "Connect DeepARAM",
    `<h1>Let ${esc(client.name)} read your DeepARAM stats?</h1>
<p>It will be able to read, not change:</p>
<ul><li>your saved ARAM Mayhem games and per-champion record</li><li>owner-only augment numbers</li></ul>
<p>It sends you back to <code>${esc(host)}</code>. You can disconnect it there at any time.</p>
<form method="post" class="row"><input type="hidden" name="request" value="${esc(id)}">
<button class="no" name="decision" value="deny">Deny</button><button class="ok" name="decision" value="allow">Allow</button></form>`,
  );
}

export async function POST(req: Request) {
  const account = await currentAccount().catch(() => null);
  if (!account?.owner) return problem("Sign in as the owner first.", 401);
  const form = new URLSearchParams(await req.text());
  const r = await takePending(form.get("request"), account.id);
  if (!r) return problem("This request has expired. Start connecting again from the app.");
  if (form.get("decision") !== "allow") return back(r.redirectUri, { error: "access_denied", state: r.state, iss: issuer(req) });
  const code = await issueCode(r, account.id);
  return back(r.redirectUri, { code, state: r.state, iss: issuer(req) });
}
