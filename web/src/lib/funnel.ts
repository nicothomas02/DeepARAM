// The site's own visit counts (owner request 2026-12-14): which pages bring visitors, which lead to the app download,
// shared by the browser (components/VisitCounter.tsx) and /api/hit. Nothing personal is kept: no cookies are set, no
// IP or browser details are stored, and only daily totals per (day, kind, page pattern, referrer kind) are written.

export const KINDS = ["view", "download"] as const;
export type Kind = (typeof KINDS)[number];
export const REFS = ["search", "social", "direct", "other", "site"] as const;
export type Ref = (typeof REFS)[number];
export type Hit = [Kind, string, Ref];

/** Every page the site has, as its route pattern (src/app). Any other address counts as "other". */
export const ROUTES = [
  "/",
  "/account",
  "/account/edit",
  "/answers",
  "/augments/[slug]",
  "/calculators",
  "/champions",
  "/champions/[alias]",
  "/download",
  "/info",
  "/items/[slug]",
  "/kitchen",
  "/kitchen/[date]",
  "/methodology",
  "/offline",
  "/patches",
  "/patches/[patch]",
  "/pbe",
  "/privacy",
  "/profile/[platform]/[riotId]",
  "/share/builds",
  "/simulator",
  "/terms",
  "/tier-list",
  "/tools/[slug]",
  "other",
] as const;
const KNOWN = new Set<string>(ROUTES);

const PATTERNS: [RegExp, string][] = ROUTES.filter((r) => r.includes("[")).map((r) => [
  new RegExp(`^${r.replace(/\[[^\]]+\]/g, "[^/]+")}$`),
  r,
]);

/** A page address as its route pattern: /champions/Ahri -> /champions/[alias]; unknown addresses -> "other". */
export function routeOf(path: string): string {
  let p = (path.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  if (!p.startsWith("/")) p = `/${p}`;
  if (KNOWN.has(p)) return p;
  for (const [re, r] of PATTERNS) if (re.test(p)) return r;
  return "other";
}

const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|qwant|naver|seznam|brave|startpage|sogou|so\.com|search\.)/i;
const SOCIAL =
  /(^|\.)(reddit|redd\.it|twitter|x\.com|t\.co|facebook|fb\.|instagram|tiktok|youtube|youtu\.be|discord|twitch|threads\.net|bsky|vk\.com|weibo|bilibili|telegram|t\.me|whatsapp|linkedin|pinterest|lnkd\.in)/i;

/** What kind of place a visit came from: only the kind is kept, never the address. */
export function refKind(referrer: string, ownHost: string): Ref {
  if (!referrer) return "direct";
  let host = "";
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    return "other";
  }
  if (!host) return "direct";
  if (host === ownHost.toLowerCase()) return "site";
  if (SEARCH.test(host)) return "search";
  if (SOCIAL.test(host)) return "social";
  return "other";
}

type PrivacyNav = { doNotTrack?: string | null; globalPrivacyControl?: boolean };

/** Do Not Track or Global Privacy Control on: send nothing at all. */
export function optedOut(nav: PrivacyNav, win?: { doNotTrack?: string | null }): boolean {
  if (nav.globalPrivacyControl === true) return true;
  const dnt = nav.doNotTrack ?? win?.doNotTrack;
  return dnt === "1" || dnt === "yes";
}

export const MAX_HITS = 40;

/** Checks a beacon body and adds it up per (kind, route, ref). Anything unknown is dropped. */
export function tally(body: unknown): Map<string, { kind: Kind; route: string; ref: Ref; n: number }> {
  const out = new Map<string, { kind: Kind; route: string; ref: Ref; n: number }>();
  const list = body && typeof body === "object" && Array.isArray((body as { e?: unknown }).e) ? (body as { e: unknown[] }).e : [];
  for (const x of list.slice(0, MAX_HITS)) {
    if (!Array.isArray(x) || x.length !== 3) continue;
    const [kind, route, ref] = x;
    if (!(KINDS as readonly unknown[]).includes(kind) || typeof route !== "string" || !KNOWN.has(route) || !(REFS as readonly unknown[]).includes(ref)) continue;
    const key = `${kind}|${route}|${ref}`;
    const row = out.get(key);
    if (row) row.n++;
    else out.set(key, { kind: kind as Kind, route, ref: ref as Ref, n: 1 });
  }
  return out;
}

/** The UTC day, YYYY-MM-DD. */
export const dayOf = (d: Date) => d.toISOString().slice(0, 10);

export type FunnelRow = { day: string; kind: string; route: string; ref: string; n: number };

/** The owner page's step totals and per-page table for the days in [from, to]. */
export function funnelTotals(hits: FunnelRow[], sharers: { day: string; n: number }[], from: string, to: string) {
  const inRange = (d: string) => d >= from && d <= to;
  const rows = hits.filter((h) => inRange(h.day));
  const sum = (f: (h: FunnelRow) => boolean) => rows.filter(f).reduce((a, h) => a + h.n, 0);
  const pages = new Map<string, { route: string; views: number; search: number; social: number; downloads: number }>();
  const page = (route: string) => {
    let p = pages.get(route);
    if (!p) pages.set(route, (p = { route, views: 0, search: 0, social: 0, downloads: 0 }));
    return p;
  };
  for (const h of rows) {
    const p = page(h.route);
    if (h.kind === "view") {
      p.views += h.n;
      if (h.ref === "search") p.search += h.n;
      if (h.ref === "social") p.social += h.n;
    } else if (h.kind === "download") p.downloads += h.n;
  }
  return {
    views: sum((h) => h.kind === "view"),
    downloadPage: sum((h) => h.kind === "view" && h.route === "/download"),
    downloads: sum((h) => h.kind === "download"),
    sharers: sharers.filter((s) => inRange(s.day)).reduce((a, s) => a + s.n, 0),
    pages: [...pages.values()].sort((a, b) => b.views - a.views || b.downloads - a.downloads),
  };
}
