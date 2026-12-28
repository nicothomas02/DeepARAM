import "server-only";
import { livePatch } from "./highlights";
import { readRepoJson } from "./repo-data";

// When an augment pays off: its results by the augment pick it was taken at (1st to 4th), all champions together
// (Nico 2026-12-21, idea 2 of his VOD notes; data/cn/augment_timing.py, one file per patch). His own archive showed no
// pick-order effect on 2026-11-28 (12,490 rows, augment-deep-review); this sample is millions of picks per augment.
//
// Each augment's lift over the average pick at that round, fitted as a straight line over its own rounds: at least
// ROUND_MIN_GAMES games and USUAL_SHARE of its most common round's (weighted by each round's sampling noise). An augment
// is marked
//   "early": its lift falls by at least TIMING_POINTS per round and the fall is at least TIMING_Z standard errors
//            (stackers and scalers: Bouncing Bees, Draw Your Sword, Armored Impact, Infinite Recursion);
//   "late":  its lift rises by as much (late stabilizers: With Haste, Overextender, Get Excited!).
// Backtest (marks on one patch, checked on the next; Pentakill Empowers left out):
//   16.22 -> 16.23: 35 early, 43 late; every one still leaned the same way, 91% / 98% still marked.
//   16.23 -> 16.24: 37 early, 52 late; every one the same way, 86% / 94% still marked. Slopes correlate 0.99-1.00.
// Rounds outside an augment's own are left out since 2026-12-28 (USUAL_SHARE): the three Breads and Hand of Baron were
// marked "early" on a round they are hardly ever taken at.
//
// Public pages show the round pick shares (pick rates) and the early / late word. The win rates and lifts by round
// are the signed-in owner's (Riot's policy, lib/augment-policy.ts; lib/owner-points.ts -> /api/owner/points).
export const ROUND_MIN_GAMES = 20_000;
export const TIMING_POINTS = 0.005;
export const TIMING_Z = 3;
/** A round is one of the augment's own when it is taken there at least this share as often as at its most common round.
 *  The table's round is the pick's place in the player's augment list, and Pentakill's two cards fill the first two
 *  places, so rare rounds mostly describe that headliner, not the card (data/cn/augment_timing.py USUAL_SHARE). */
export const USUAL_SHARE = 0.15;
const PENTAKILL = new Set([3170, 3171, 3172, 3173, 3176]);

export type AugmentTiming = "early" | "late";
/** [round 1-4, games, win rate, lift over the round's average pick]. */
export type RoundRow = [number, number, number, number];

type File = { version: string; augments: Record<string, RoundRow[]> };
let cache: { patch: string | null; file: File | null } | null = null;

function file(): File | null {
  const patch = livePatch();
  if (!cache || cache.patch !== patch) cache = { patch, file: patch ? readRepoJson<File>(`data/cn/augment_timing/${patch}.json`) : null };
  return cache.file;
}

/** The augment's rows by round on the live patch (empty without a file). */
export function augmentRounds(id: number | string): RoundRow[] {
  return file()?.augments[String(id)] ?? [];
}

/** Every augment with rows on the live patch. */
export function timedAugments(): string[] {
  return Object.keys(file()?.augments ?? {});
}

/** Lift change per round and its standard error, over the augment's own rounds; null under two of them. */
export function roundSlope(rows: RoundRow[]): { slope: number; se: number } | null {
  const top = Math.max(0, ...rows.map(([, games]) => games));
  const r = rows.filter(([, games, wr]) => games >= ROUND_MIN_GAMES && games >= USUAL_SHARE * top && wr > 0 && wr < 1);
  if (r.length < 2) return null;
  const w = r.map(([, games, wr]) => games / (wr * (1 - wr)));
  const W = w.reduce((s, x) => s + x, 0);
  const mx = r.reduce((s, x, i) => s + w[i] * x[0], 0) / W;
  const my = r.reduce((s, x, i) => s + w[i] * x[3], 0) / W;
  const sxx = r.reduce((s, x, i) => s + w[i] * (x[0] - mx) ** 2, 0);
  if (!sxx) return null;
  const slope = r.reduce((s, x, i) => s + w[i] * (x[0] - mx) * (x[3] - my), 0) / sxx;
  return { slope, se: Math.sqrt(1 / sxx) };
}

export function timingOf(rows: RoundRow[]): AugmentTiming | undefined {
  const s = roundSlope(rows);
  if (!s || Math.abs(s.slope) < TIMING_POINTS || Math.abs(s.slope) < TIMING_Z * s.se) return undefined;
  return s.slope < 0 ? "early" : "late";
}

/** Early / late mark for one augment on the live patch. */
export function augmentTiming(id: number | string): AugmentTiming | undefined {
  return PENTAKILL.has(Number(id)) ? undefined : timingOf(augmentRounds(id));
}

/** Share of the augment's picks at each of the four augment picks, from real picks (null without enough games). */
export function roundShares(id: number | string, minGames = 1000): number[] | null {
  const rows = augmentRounds(id);
  const tot = rows.reduce((s, r) => s + r[1], 0);
  if (tot < minGames) return null;
  const out = [0, 0, 0, 0];
  for (const [round, games] of rows) if (round >= 1 && round <= 4) out[round - 1] = games / tot;
  return out;
}
