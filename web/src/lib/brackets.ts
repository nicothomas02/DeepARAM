import "server-only";
import championIds from "@/data/champion-ids.json";
import { readRepoJson } from "./repo-data";

// Champion win and pick rates by skill bracket (casual, top 5%), for the Tier List's bracket filter.
// Brackets come from a rating built from who beat whom in each region, not official ranks, and only some patches
// have them (data/aramhex/fetch.py). Players without a rating count only in "All players".

// Mid was merged into All players (Nico 2026-11-28, research/options-audit: rank correlation .955 with All players,
// 0.17 pts average cost of ignoring it).
export const BRACKETS = ["casual", "high"] as const;
export type Bracket = (typeof BRACKETS)[number];
/** Per patch, per bracket: matches (bracket games / 10, so pick rates sum to 10 like the main table) and each
 *  champion's [win rate, pick rate]. */
export type BracketData = Record<string, Partial<Record<Bracket, { matches: number; champs: Record<string, [number, number]>; from?: string }>>>;

// A patch with no bracket tables yet (a new patch's first days) gets "{live}+" bracket numbers (Nico 2026-12-11: patch+
// wherever possible): its own all-players rates plus each champion's bracket gap on the newest earlier patch that has
// brackets (win rate: + bracket minus all players; pick rate: x bracket over all players), marked `from` that patch.
// Backtest on AramHex 16.20-16.23 (champions with 2,000+ bracket games, RMS error in pts against the next patch's own
// bracket rate): Top 5% 0.35-0.68 with the gap vs 0.82-1.91 borrowing the earlier patch's bracket numbers as they were;
// Casual 0.19-0.43 vs 0.68-1.64 (research/pooling/brackets-gap-bt-2026-12-11.py). The PC app's method (options audit).
function gapBrackets(out: BracketData, patches: string[], all: (p: string) => Record<string, [number, number]> | null) {
  for (const p of patches) {
    if (out[p]) continue;
    const prev = [...patches.slice(0, patches.indexOf(p))].reverse().find((x) => out[x] && !BRACKETS.some((b) => out[x][b]?.from));
    const now = all(p);
    const was = prev ? all(prev) : null;
    if (!prev || !now || !was) continue;
    const rate = (t: Record<string, [number, number]>, id: string) => {
      const n = Object.values(t).reduce((s, [g]) => s + g, 0) / 10;
      const [g, w] = t[id] ?? [0, 0];
      return g > 0 && n > 0 ? ([w / g, g / n] as const) : null;
    };
    const matchesNow = Object.values(now).reduce((s, [g]) => s + g, 0) / 10;
    const matchesWas = Object.values(was).reduce((s, [g]) => s + g, 0) / 10;
    for (const b of BRACKETS) {
      const src = out[prev][b];
      if (!src) continue;
      const champs: Record<string, [number, number]> = {};
      for (const [id] of Object.entries(now)) {
        const a = ALIAS[id];
        const [n, w0] = [rate(now, id), rate(was, id)];
        const bb = a ? src.champs[a] : undefined;
        if (!a || !n || !w0 || !bb) continue;
        const wr = Math.min(0.99, Math.max(0.01, n[0] + bb[0] - w0[0]));
        champs[a] = [Math.round(wr * 1e4) / 1e4, Math.round(n[1] * (bb[1] / w0[1]) * 1e4) / 1e4];
      }
      if (Object.keys(champs).length) (out[p] ??= {})[b] = { matches: Math.round(src.matches * (matchesNow / (matchesWas || 1))), champs, from: prev };
    }
  }
}

const ALIAS = Object.fromEntries(Object.entries(championIds as Record<string, number>).map(([a, id]) => [String(id), a]));

export function bracketData(): BracketData {
  const out: BracketData = {};
  const patches = readRepoJson<{ patches: string[] }>("data/aramhex/patches/index.json")?.patches ?? [];
  for (const p of patches) {
    for (const b of BRACKETS) {
      const h = readRepoJson<Record<string, [number, number]>>(`data/aramhex/patches/${p}/bands/${b}/heroes.json`);
      if (!h) continue;
      const matches = Object.values(h).reduce((s, [g]) => s + g, 0) / 10;
      const champs: Record<string, [number, number]> = {};
      for (const [id, [g, w]] of Object.entries(h)) {
        const a = ALIAS[id];
        if (a && g > 0) champs[a] = [Math.round((w / g) * 1e4) / 1e4, Math.round((g / matches) * 1e4) / 1e4];
      }
      (out[p] ??= {})[b] = { matches: Math.round(matches), champs };
    }
  }
  gapBrackets(out, patches, (p) => readRepoJson<Record<string, [number, number]>>(`data/aramhex/patches/${p}/heroes.json`));
  return out;
}

/** One champion's [win rate, pick rate] per skill bracket from the newest patch that has brackets (up to `patch`),
 *  with that patch, or null when none has them. */
export function championBrackets(alias: string, patch: string | null) {
  const data = bracketData();
  const key = (p: string) => p.split(".").map(Number);
  const newer = (a: string, b: string) => key(a)[0] - key(b)[0] || key(a)[1] - key(b)[1];
  const p = Object.keys(data)
    .filter((x) => !patch || newer(x, patch) <= 0)
    .sort(newer)
    .reverse()
    .find((x) => BRACKETS.some((b) => data[x][b]?.champs[alias]));
  if (!p) return null;
  const rates: Partial<Record<Bracket, [number, number]>> = {};
  for (const b of BRACKETS) {
    const c = data[p][b]?.champs[alias];
    if (c) rates[b] = c;
  }
  return { patch: p, rates };
}
