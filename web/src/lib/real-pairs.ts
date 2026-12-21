import "server-only";
import championIds from "@/data/champion-ids.json";
import { livePatch } from "./highlights";
import { readRepoJson } from "./repo-data";

// Augment pairs as real games play them (Nico 2026-12-21, idea 3 of his VOD notes; data/cn/augment_pairs.py): for each
// champion, players who held both augments of a pair, their win rate, and the win rate the two augments' own results
// predict. The pair's synergy is the difference (lift). A pair is
//   proven:   the whole 95% range of the lift sits at least PAIR_POINTS above zero, with PAIR_MIN_GAMES games;
//   clashing: the whole range sits at least PAIR_POINTS below zero, with as many games.
// The confirmed-mechanic pairs (lib/augment-synergy.ts: champion page Augment synergies, the table's re-rank, the apps'
// feed) drop a rule whose real games clearly go the other way (data first, Nico 2026-12-10: real data vetoes a rule) and
// mark one they back. Public pages get the mark only; the lift is the owner's. data/cn/augment_pairs.py keeps only
// pairs that already pass this (with expected = the two augments added up on the logit scale).
export const PAIR_POINTS = 0.01;
export const PAIR_MIN_GAMES = 1000;

type File = { version: string; champions: Record<string, [number, number, number, number, number, number][]> };
export type RealPair = { a: number; b: number; games: number; winRate: number; expected: number; lift: number; low: number; high: number };

const IDS = championIds as Record<string, number>;
const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
let cache: { patch: string | null; file: File | null } | null = null;

function file(): File | null {
  const patch = livePatch();
  if (!cache || cache.patch !== patch) cache = { patch, file: patch ? readRepoJson<File>(`data/cn/augment_pairs/${patch}.json`) : null };
  return cache.file;
}

/** Pair key ("a-b", smaller id first) -> the pair's real numbers on this champion (live patch). */
export function realPairs(alias: string): Map<string, RealPair> {
  const rows = file()?.champions[String(IDS[alias] ?? -1)] ?? [];
  return new Map(
    rows.map(([a, b, games, winRate, expected, lift]) => {
      const h = 1.96 * Math.sqrt((winRate * (1 - winRate)) / Math.max(1, games));
      return [key(a, b), { a, b, games, winRate, expected, lift, low: lift - h, high: lift + h }];
    }),
  );
}

export type PairVerdict = "proven" | "clashing";

export function pairVerdict(p: RealPair | undefined): PairVerdict | undefined {
  if (!p || p.games < PAIR_MIN_GAMES) return undefined;
  if (p.low >= PAIR_POINTS) return "proven";
  if (p.high <= -PAIR_POINTS) return "clashing";
  return undefined;
}

export const pairKey = key;
