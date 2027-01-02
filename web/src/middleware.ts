import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { canonicalPath } from "@/lib/page-slugs";
import { visitorKey } from "@/lib/visitor-key";

// Per-visitor limits on the routes that cost something: browser error reports (/api/log, so they can't
// flood the logs), signing in, and the writes (public profiles, shared games,
// account changes, builds sent to The Kitchen, Contact us messages). On Cloudflare the counts come from the Worker's
// rate-limit bindings (wrangler.jsonc "ratelimits"), shared by every request in a location; elsewhere,
// or if a binding is missing, from this instance's memory, which is approximate.
type Rule = { binding: string; limit: number; message: string };
const LOG: Rule = { binding: "RL_LOG", limit: 30, message: "Too many reports." };
const HIT: Rule = { binding: "RL_LOG", limit: 30, message: "Too many." };
const WRITE: Rule = { binding: "RL_WRITE", limit: 10, message: "Too many submissions." };
// My Stats sends a player's shared games 50 at a time, so a first share of 1,000 games is 20 requests.
const SHARE: Rule = { binding: "RL_SHARE", limit: 60, message: "Too many uploads." };
// Signing in and creating accounts: few per minute, so passwords can't be guessed quickly.
const SIGNIN: Rule = { binding: "RL_WRITE", limit: 10, message: "Too many tries." };
const WINDOW = 60_000; // all limits are per minute, matching the bindings' period

function ruleFor(req: NextRequest): Rule | null {
  const path = req.nextUrl.pathname;
  if (path === "/api/log") return LOG;
  // Visit counts: one beacon per visit, so 30 a minute is far above any real visitor.
  if (path === "/api/hit") return HIT;
  if (path === "/api/games") return req.method === "GET" ? null : SHARE;
  // The owner's own games go to their account 100 at a time, the same way.
  if (path === "/api/history") return req.method === "GET" ? null : SHARE;
  // The owner's PC app sends the live game for the iPhone every few seconds during a game.
  if (path === "/api/widget/live") return SHARE;
  // The MCP servers (app/mcp) and their OAuth endpoints: assistants call these a few times per answer.
  if (path === "/mcp" || path === "/mcp/owner" || path.startsWith("/api/mcp/")) return req.method === "POST" ? SHARE : null;
  if (path.startsWith("/api/account")) {
    // Sign in with Google, Apple and the rest start and finish with GETs (Apple's finish is a POST).
    if (path.startsWith("/api/account/oauth/")) return SIGNIN;
    if (req.method === "GET") return null;
    // Saving Favorites and settings happens as you click; the rest is signing in and account changes.
    return req.method === "PUT" ? SHARE : SIGNIN;
  }
  if (req.method === "POST") return WRITE;
  return null;
}

type Limiter = { limit(o: { key: string }): Promise<{ success: boolean }> };
function binding(name: string): Limiter | null {
  try {
    const b = (getCloudflareContext().env as unknown as Record<string, unknown>)[name] as Limiter | undefined;
    return b && typeof b.limit === "function" ? b : null;
  } catch {
    return null; // not running on Cloudflare
  }
}

const hits = new Map<string, { n: number; reset: number }>();
function memoryAllows(key: string, limit: number) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  const h = hits.get(key);
  if (!h || h.reset < now) hits.set(key, { n: 1, reset: now + WINDOW });
  else if (++h.n > limit) return false;
  return true;
}

export async function middleware(req: NextRequest) {
  const fixed = canonicalPath(req.nextUrl.pathname);
  if (fixed) {
    const url = req.nextUrl.clone();
    url.pathname = fixed;
    return NextResponse.redirect(url, 308);
  }
  const rule = ruleFor(req);
  if (!rule) return NextResponse.next();
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  // One budget per IPv4 address, or per IPv6 /64 network: a single IPv6 visitor holds a whole /64 of addresses.
  const key = `${rule.binding}:${visitorKey(ip)}`;
  const limiter = binding(rule.binding);
  let ok: boolean;
  try {
    ok = limiter ? (await limiter.limit({ key })).success : memoryAllows(key, rule.limit);
  } catch {
    ok = memoryAllows(key, rule.limit);
  }
  if (ok) return NextResponse.next();
  return NextResponse.json(
    { error: `${rule.message} Try again in a minute.` },
    { status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" } },
  );
}

export const config = { matcher: ["/api/log", "/api/hit", "/api/profile", "/api/games", "/api/history", "/api/account", "/api/account/:path*", "/api/contact", "/mcp", "/mcp/owner", "/api/mcp/:path*", "/champions/:alias", "/items/:slug", "/augments/:slug"] };
