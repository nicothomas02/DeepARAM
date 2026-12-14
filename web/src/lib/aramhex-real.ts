import "server-only";
import { MIN_GAMES } from "./card-score";
import { readRepoJson } from "./repo-data";

// Real game counts straight from the AramHex files (data/aramhex/patches/<latest>/, written by fetch.py), for the
// tabs the 101 feed never covered: Weapon of Destiny's first item and the Pentakill Empowers. Both pool earlier patches
// in where nothing changed ("{live}+", poolTables), so a new patch's first days don't stand alone.

/** One of the latest AramHex patch's files, or null before the first fetch. */
export function aramhexLatest<T>(name: string): T | null {
  const latest = readRepoJson<{ latest: string }>("data/aramhex/patches/index.json")?.latest;
  return latest ? readRepoJson<T>(`data/aramhex/patches/${latest}/${name}.json`) : null;
}

type Index = { latest: string; patches: string[] };
const carried = (patch: string) => new Set(readRepoJson<{ carried_from_earlier_patch?: string[] }>(`data/aramhex/patches/${patch}/meta.json`)?.carried_from_earlier_patch ?? []);

/**
 * One AramHex table over its own patches, newest first: the newest patch whose table is its own games (16.24's first
 * snapshot reused 16.23's items, boots, cores and Destiny: data/aramhex/common.py own_patch), then up to `depth`
 * earlier patches that have it, skipping copies. For the "{live}+" pooling (poolTables).
 */
export function aramhexHistory<T>(name: string, depth = POOL_DEPTH): { patch: string; table: T }[] {
  const idx = readRepoJson<Index>("data/aramhex/patches/index.json");
  const out: { patch: string; table: T }[] = [];
  for (const p of [...(idx?.patches ?? [])].reverse()) {
    if (carried(p).has(name)) continue;
    const table = readRepoJson<T>(`data/aramhex/patches/${p}/${name}.json`);
    if (!table) continue;
    out.push({ patch: p, table });
    if (out.length > depth) break;
  }
  return out;
}

// "{live}+" pooling, the same as data/aramhex/common.py pool (decay weights): each row's lead over the table's average
// on the newest patch, combined with up to POOL_DEPTH earlier patches weighted by precision x POOL_DECAY per patch
// back; an earlier lead more than POOL_GATE standard errors from the newest (a change) or a missing row ends the chain.
export const POOL_DEPTH = 2;
const POOL_DECAY = 0.5;
const POOL_GATE = 4;
type Rows = Record<string, [number, number]>;
function leads(rows: Rows): Map<string, { x: number; v: number; g: number }> {
  const ok = Object.entries(rows).filter(([, [g]]) => g > 0);
  const total = ok.reduce((t, [, [g]]) => t + g, 0);
  if (!total) return new Map();
  const mean = ok.reduce((t, [, [, w]]) => t + w, 0) / total;
  return new Map(ok.map(([k, [g, w]]) => [k, { x: w / g - mean, v: Math.max((w / g) * (1 - w / g), 0.05) / g, g }]));
}
/** {key: pooled win rate, the games its precision is worth, patches used} for the newest table's rows (history newest first). */
export function poolTables(history: Rows[]): Map<string, { winRate: number; games: number; patches: number }> {
  const now = history[0] ?? {};
  const total = Object.values(now).reduce((t, [g]) => t + (g > 0 ? g : 0), 0);
  const out = new Map<string, { winRate: number; games: number; patches: number }>();
  if (!total) return out;
  const mean = Object.values(now).reduce((t, [g, w]) => t + (g > 0 ? w : 0), 0) / total;
  const tables = history.slice(0, POOL_DEPTH + 1).map(leads);
  for (const [k, { x: x0, v: v0, g: n0 }] of tables[0]) {
    const ws = [1 / v0];
    const xs = [x0];
    const vs = [v0];
    for (let age = 1; age < tables.length; age++) {
      const r = tables[age].get(k);
      if (!r || Math.abs(r.x - x0) > POOL_GATE * Math.sqrt(r.v + v0)) break;
      ws.push(POOL_DECAY ** age / r.v);
      xs.push(r.x);
      vs.push(r.v);
    }
    const W = ws.reduce((a, b) => a + b, 0);
    const lead = ws.reduce((a, w, i) => a + w * xs[i], 0) / W;
    const variance = ws.reduce((a, w, i) => a + w * w * vs[i], 0) / W / W;
    const wr = Math.min(Math.max(mean + lead, 0.01), 0.99);
    out.set(k, { winRate: wr, games: Math.max(n0, Math.round(Math.max(wr * (1 - wr), 0.05) / variance)), patches: xs.length });
  }
  return out;
}
/** A table's rows with games and wins replaced by their pooled values (poolTables) where earlier patches pooled in. */
export function pooledRows(history: Rows[]): Rows {
  const pooled = poolTables(history);
  const out: Rows = {};
  for (const [k, [g, w]] of Object.entries(history[0] ?? {})) {
    const p = pooled.get(k);
    out[k] = p && p.patches > 1 ? [p.games, Math.round(p.winRate * p.games)] : [g, w];
  }
  return out;
}

/** The latest AramHex patch, as fetch.py names it ("16.23"). */
export const aramhexPatch = () => readRepoJson<{ latest: string }>("data/aramhex/patches/index.json")?.latest ?? null;

export type Count = { games: number; wins: number; /** Expected win rate for these games (their champions' average). */ base: number };

/**
 * Win rate above expectation for each row, shrunk toward the rows' average by how many games it has (empirical
 * Bayes: the spread between rows beyond what sampling explains decides how far a row's own number is trusted).
 * The same idea as the card's DeepScore shrink (lib/card-score.ts scoreRows), on lifts so champions of different
 * strength compare fairly.
 */
export function shrunkLifts(rows: Count[]): number[] {
  const ok = rows.filter((r) => r.games > 0);
  if (!ok.length) return rows.map(() => 0);
  const lift = (r: Count) => (r.games ? r.wins / r.games - r.base : 0);
  const v = (r: Count) => Math.max(1e-4, r.base * (1 - r.base)) / Math.max(1, r.games);
  const n = ok.reduce((t, r) => t + r.games, 0);
  const mean = ok.reduce((t, r) => t + r.games * lift(r), 0) / n;
  const spread = ok.reduce((t, r) => t + r.games * (lift(r) - mean) ** 2, 0) / n;
  const noise = ok.reduce((t, r) => t + r.games * v(r), 0) / n;
  const tau2 = Math.max(1e-6, spread - noise);
  return rows.map((r) => (r.games ? mean + (tau2 / (tau2 + v(r))) * (lift(r) - mean) : mean));
}

/** Options in DeepScore order: those with MIN_GAMES real games first (else the most played alone may lead, so a tiny
 *  sample can't win; lib/card-score.ts canLead), each group by shrunk lift. Weapon of Destiny and Pentakill picks (Nico 2026-12-06). */
export function byDeepScore<T extends { games: number; lift: number }>(opts: T[], lift: (o: T) => number = (o) => o.lift): T[] {
  const lead = mayLead(opts);
  return [...opts].sort((a, b) => Number(lead(b)) - Number(lead(a)) || lift(b) - lift(a));
}

/** Which options may lead: MIN_GAMES real games, else only the most played. */
export function mayLead<T extends { games: number }>(opts: T[]): (o: T) => boolean {
  const most = opts.reduce<T | null>((a, b) => (!a || b.games > a.games ? b : a), null);
  return opts.some((o) => o.games >= MIN_GAMES) ? (o) => o.games >= MIN_GAMES : (o) => o === most;
}
