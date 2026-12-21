import "server-only";
import championIds from "@/data/champion-ids.json";
import { livePatch } from "./highlights";
import { readRepoJson } from "./repo-data";

// Bait and sleeper augments (Nico 2026-12-21, idea 1 of his VOD notes): per champion, each augment's lift over the
// champion's own win rate and its 95% range, from a much larger sample than the champion page's own tables
// (data/cn/augment_perf.py, one file per patch, every champion's augments with their games).
//
//   Bait: a popular pick here (at least BAIT_SHARE of the champion's games) whose whole range sits at least
//         FLAG_POINTS below the champion's win rate: many players take it, and they win clearly less often with it.
//   Sleeper: a rare pick here (under SLEEPER_SHARE of the champion's games, at least SLEEPER_MIN_GAMES games) whose
//         whole range sits at least FLAG_POINTS above: few players take it, and they win clearly more often with it.
//
// Backtest (research 2026-12-21, flags on one patch checked on the next; Pentakill Empowers left out):
//   16.22 -> 16.23: 347 baits, 100% still below the champion's win rate (mean -3.3 pts), 75% still flagged;
//                   235 sleepers, 99.6% still above (mean +4.3 pts), 80% still flagged.
//   16.23 -> 16.24: 385 baits, 99.5% still below (mean -3.2), 77% still flagged; 245 sleepers, 100% above (mean +4.0), 75%.
// On 16.24: 331 baits on 144 champions, 202 sleepers on 130 (Hand of Baron on 112 of them: a late, rarely offered pick).
// Holding an augment and winning are correlated; neither flag proves the augment causes it.
//
// Riot's policy rules out augment win rates on the public site (lib/augment-policy.ts): pages get the flag alone. The
// lift numbers go to the signed-in owner only (lib/owner-points.ts -> /api/owner/points).
export const BAIT_SHARE = 0.05;
export const SLEEPER_SHARE = 0.01;
export const SLEEPER_MIN_GAMES = 1000;
export const FLAG_POINTS = 0.02;
// Pentakill Empowers sit in the same table but are the Pentakill headliner's own picks (lib/pentakill.ts).
const PENTAKILL = new Set([3170, 3171, 3172, 3173, 3176]);

export type AugmentFlag = "bait" | "sleeper";
/** One augment on one champion: games, lift over the champion's win rate, its 95% range (fractions), share of games. */
export type AugmentPerf = { games: number; lift: number; low: number; high: number; share: number };

type File = {
  version: string;
  champions: Record<string, { games: number; win_rate: number; augments: [number, number, number, number, number][] }>;
};

const IDS = championIds as Record<string, number>;
let cache: { patch: string | null; file: File | null } | null = null;

function file(): File | null {
  const patch = livePatch();
  if (!cache || cache.patch !== patch) cache = { patch, file: patch ? readRepoJson<File>(`data/cn/augment_perf/${patch}.json`) : null };
  return cache.file;
}

/** Augment id -> its numbers on this champion (live patch), or an empty map when there's no file. */
export function augmentPerf(alias: string): Map<number, AugmentPerf> {
  const c = file()?.champions[String(IDS[alias] ?? -1)];
  if (!c?.games) return new Map();
  return new Map(
    c.augments.flatMap(([id, games, lift, low, high]) => (PENTAKILL.has(id) ? [] : [[id, { games, lift, low, high, share: games / c.games }]])),
  );
}

export function augmentFlag(p: AugmentPerf | undefined): AugmentFlag | undefined {
  if (!p) return undefined;
  if (p.share >= BAIT_SHARE && p.high <= -FLAG_POINTS) return "bait";
  if (p.share < SLEEPER_SHARE && p.games >= SLEEPER_MIN_GAMES && p.low >= FLAG_POINTS) return "sleeper";
  return undefined;
}

/** The champion's win rate in the same sample (the lifts are over it), or null. */
export function augmentBase(alias: string): number | null {
  return file()?.champions[String(IDS[alias] ?? -1)]?.win_rate ?? null;
}

/** Augment id -> bait or sleeper on this champion (only the flagged ones). */
export function augmentFlags(alias: string): Map<number, AugmentFlag> {
  const out = new Map<number, AugmentFlag>();
  for (const [id, p] of augmentPerf(alias)) {
    const f = augmentFlag(p);
    if (f) out.set(id, f);
  }
  return out;
}
