import "server-only";
import { sha256 } from "@/lib/account-session";
import { db } from "@/lib/accounts";

// OAuth 2.1 for the owner's MCP endpoint (/mcp/owner), as the MCP authorization spec asks: an assistant registers
// itself (dynamic client registration), sends the owner to /api/mcp/oauth/authorize, where the signed-in owner
// approves it, then trades the code (with PKCE) for an access token. Only the site owner's account can approve, so
// tokens only ever read the owner's own data. Tokens and codes are stored as SHA-256 hashes. Data: PROFILES D1.

export const SCOPE = "owner:read";
export const ACCESS_TTL = 3600_000; // 1 hour
export const REFRESH_TTL = 60 * 86_400_000; // 60 days, renewed on every refresh
const CODE_TTL = 5 * 60_000;
const PENDING_TTL = 10 * 60_000;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS mcp_clients (id TEXT PRIMARY KEY, name TEXT, redirect_uris TEXT NOT NULL, created INTEGER NOT NULL)`,
  // kind: pending (an authorize page waiting for the owner's click), code, access, refresh
  `CREATE TABLE IF NOT EXISTS mcp_grants (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, client TEXT NOT NULL, account TEXT,
    data TEXT NOT NULL DEFAULT '{}', expires INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mcp_grants_expires ON mcp_grants (expires)`,
];

let ready: Promise<void> | null = null;
async function tables() {
  const d = await db();
  ready ??= d.batch(SCHEMA.map((s) => d.prepare(s))).then(
    () => undefined,
    (e) => {
      ready = null;
      throw e;
    },
  );
  await ready;
  return d;
}

export function randomToken(bytes = 32): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const issuer = (req: Request) => new URL(req.url).origin;

export function authServerMetadata(req: Request) {
  const base = issuer(req);
  return {
    issuer: base,
    authorization_endpoint: `${base}/api/mcp/oauth/authorize`,
    token_endpoint: `${base}/api/mcp/oauth/token`,
    registration_endpoint: `${base}/api/mcp/oauth/register`,
    revocation_endpoint: `${base}/api/mcp/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [SCOPE],
  };
}

export function resourceMetadata(req: Request) {
  const base = issuer(req);
  return {
    resource: `${base}/mcp/owner`,
    authorization_servers: [base],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "DeepARAM (owner)",
  };
}

// ---- clients -------------------------------------------------------------------------------------------------------

/** Redirect addresses an assistant may register: https anywhere, or http on this computer (desktop apps). */
export function okRedirect(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 500) return false;
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]");
  } catch {
    return false;
  }
}

export type Client = { id: string; name: string; redirectUris: string[] };

export async function registerClient(name: string, redirectUris: string[]): Promise<Client> {
  const d = await tables();
  const id = `mcp_${randomToken(18)}`;
  await d.prepare("INSERT INTO mcp_clients (id, name, redirect_uris, created) VALUES (?, ?, ?, ?)").bind(id, name, JSON.stringify(redirectUris), Date.now()).run();
  return { id, name, redirectUris };
}

export async function getClient(id: string | null): Promise<Client | null> {
  if (!id || !/^mcp_[A-Za-z0-9_-]{10,40}$/.test(id)) return null;
  const d = await tables();
  const row = await d.prepare("SELECT id, name, redirect_uris FROM mcp_clients WHERE id = ?").bind(id).first<{ id: string; name: string; redirect_uris: string }>();
  return row ? { id: row.id, name: row.name, redirectUris: JSON.parse(row.redirect_uris) } : null;
}

// ---- grants --------------------------------------------------------------------------------------------------------

type Grant = { kind: string; client: string; account: string | null; data: Record<string, string> };

async function putGrant(kind: string, client: string, account: string | null, data: Record<string, string>, ttl: number): Promise<string> {
  const d = await tables();
  const token = randomToken();
  const now = Date.now();
  await d.batch([
    d.prepare("DELETE FROM mcp_grants WHERE expires < ?").bind(now),
    d.prepare("INSERT INTO mcp_grants (hash, kind, client, account, data, expires) VALUES (?, ?, ?, ?, ?, ?)").bind(await sha256(token), kind, client, account, JSON.stringify(data), now + ttl),
  ]);
  return token;
}

/** Reads a grant; `take` deletes it (codes, pending approvals and refresh tokens are single use). */
async function getGrant(token: unknown, kind: string, take: boolean): Promise<Grant | null> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
  const d = await tables();
  const hash = await sha256(token);
  const row = await d
    .prepare("SELECT kind, client, account, data FROM mcp_grants WHERE hash = ? AND kind = ? AND expires > ?")
    .bind(hash, kind, Date.now())
    .first<{ kind: string; client: string; account: string | null; data: string }>();
  if (!row) return null;
  if (take) {
    // Only the request that deletes it may use it, so a code can't be traded twice at once.
    const res = (await d.prepare("DELETE FROM mcp_grants WHERE hash = ?").bind(hash).run()) as { meta?: { changes?: number } };
    if (res?.meta?.changes === 0) return null;
  }
  return { kind: row.kind, client: row.client, account: row.account, data: JSON.parse(row.data) };
}

export type AuthRequest = { clientId: string; redirectUri: string; state: string; codeChallenge: string; scope: string; resource: string };

/** The authorize page's request, kept while the owner decides; the form carries only this id. */
export const savePending = (r: AuthRequest, account: string) => putGrant("pending", r.clientId, account, r as unknown as Record<string, string>, PENDING_TTL);
export async function takePending(id: unknown, account: string): Promise<AuthRequest | null> {
  const g = await getGrant(id, "pending", true);
  return g && g.account === account ? (g.data as unknown as AuthRequest) : null;
}

export const issueCode = (r: AuthRequest, account: string) =>
  putGrant("code", r.clientId, account, { redirectUri: r.redirectUri, codeChallenge: r.codeChallenge, scope: r.scope }, CODE_TTL);

async function s256(verifier: string) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return btoa(String.fromCharCode(...d)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export class OAuthError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}

async function tokens(client: string, account: string, scope: string) {
  const access = await putGrant("access", client, account, { scope }, ACCESS_TTL);
  const refresh = await putGrant("refresh", client, account, { scope }, REFRESH_TTL);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL / 1000, refresh_token: refresh, scope };
}

export async function exchangeCode(p: { code: unknown; clientId: unknown; redirectUri: unknown; verifier: unknown }) {
  if (typeof p.verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(p.verifier)) throw new OAuthError("invalid_grant", "Missing or bad code_verifier.");
  const g = await getGrant(p.code, "code", true);
  if (!g || g.client !== p.clientId || g.data.redirectUri !== p.redirectUri || !g.account) throw new OAuthError("invalid_grant", "Unknown or expired code.");
  if ((await s256(p.verifier)) !== g.data.codeChallenge) throw new OAuthError("invalid_grant", "PKCE check failed.");
  if (!(await stillOwner(g.account))) throw new OAuthError("invalid_grant", "Only the site owner can use this.");
  return tokens(g.client, g.account, g.data.scope);
}

export async function refresh(p: { token: unknown; clientId: unknown }) {
  const g = await getGrant(p.token, "refresh", true);
  if (!g || g.client !== p.clientId || !g.account || !(await stillOwner(g.account))) throw new OAuthError("invalid_grant", "Unknown or expired refresh token.");
  return tokens(g.client, g.account, g.data.scope);
}

export async function revoke(token: unknown) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,80}$/.test(token)) return;
  await (await tables()).prepare("DELETE FROM mcp_grants WHERE hash = ? AND kind IN ('access', 'refresh')").bind(await sha256(token)).run();
}

async function stillOwner(account: string) {
  const row = await (await db()).prepare("SELECT owner FROM accounts WHERE id = ?").bind(account).first<{ owner: number }>();
  return row?.owner === 1;
}

/** The owner account an `Authorization: Bearer` header belongs to, or null. */
export async function bearerAccount(req: Request): Promise<string | null> {
  const m = (req.headers.get("authorization") ?? "").match(/^Bearer\s+([A-Za-z0-9_-]{20,80})$/i);
  if (!m) return null;
  const g = await getGrant(m[1], "access", false).catch(() => null);
  if (!g?.account || !(await stillOwner(g.account).catch(() => false))) return null;
  return g.account;
}
