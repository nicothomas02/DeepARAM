// Play score (Nico 2026-12-11: personal DeepScore should "account for relevant in-game stats depending on build so wr
// and pr aren't only factors. Would filter out noise from strong teams"). One game's per-minute damage, damage taken,
// healing, takedowns and deaths, each against that champion's usual with the same kind of build (AP, attack or
// defence items), weighted by how much each moved wins beyond champion and team strength in the other players of the
// owner's archived games (data/personal-play.json, research/personal-score/export.py). Held out on 1,315 of the
// owner's games, a champion's average play score was about twice as steady half to half as its win rate and
// predicted later wins at least as well. Generic: no class or champion rules; the build only picks the baseline.
// No data imports beyond the model, so it runs in the browser with My Stats.

import model from "@/data/personal-play.json";
import type { MyStats } from "./my-stats";

type Model = {
  weights: number[];
  k: number;
  items: Record<string, string>;
  /** Per build: the mean of each stat, then its mean square. */
  builds: Record<string, number[]>;
  /** Per champion and build: games, then the mean of each stat, then its mean square. */
  champions: Record<string, Record<string, number[]>>;
  /** Per champion: its usual share of its team's damage, damage taken and healing against an even fifth. */
  roles: Record<string, number[]>;
};
const M = model as unknown as Model;

/** The build the player's finished items lean to: "ap", "ad" or "tank" (null with no big items). */
export function buildOf(stats: Partial<MyStats>): string | null {
  const n: Record<string, number> = {};
  for (let i = 0; i < 6; i++) {
    const kind = M.items[String(stats[`item${i}` as `item${0 | 1 | 2 | 3 | 4 | 5}`] ?? 0)];
    if (kind) n[kind] = (n[kind] ?? 0) + 1;
  }
  const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

/** Damage, damage taken, healing (thousands), takedowns and deaths per minute. */
function perMinute(stats: MyStats, seconds: number): number[] {
  const mins = seconds / 60;
  return [
    stats.totalDamageDealtToChampions / mins / 1000,
    (stats.totalDamageTaken ?? 0) / mins / 1000,
    (stats.totalHeal ?? 0) / mins / 1000,
    (stats.kills + stats.assists) / mins,
    stats.deaths / mins,
  ];
}

/** One game's play score in log-odds (0 = that champion+build's usual game; +0.5 is roughly 12 win-rate points),
 *  or null when the game is too short or has no build to compare against. */
export function playScore(championId: number, stats: MyStats, seconds: number): number | null {
  const build = buildOf(stats);
  if (!build || seconds < 300 || stats.totalDamageTaken === undefined) return null;
  const v = perMinute(stats, seconds);
  const usual = M.builds[build];
  const c = M.champions[String(championId)]?.[build];
  const n = c ? c[0] : 0;
  let s = 0;
  for (let i = 0; i < v.length; i++) {
    const base = ((c ? c[i + 1] * n : 0) + M.k * usual[i]) / (n + M.k);
    s += M.weights[i] * (v[i] - base);
  }
  return s;
}

/** One game's parts of the balanced champion DeepScore (Nico 2026-12-11: "make sure personal champ deepscores
 *  aren't overweighting anything"), each stat in spreads above that champion+build's usual (mean and spread shrunk
 *  M.k games toward the build's): results = [takedowns, fewer deaths]; contribution = [damage, damage taken,
 *  healing], each leaning to what the champion usually does for its team (its share of team damage, damage taken
 *  and healing), scaled so the three weights average 1. Null when the game can't be compared (as playScore).
 *  research/personal-score/balance_eq.py: equal thirds of win rate, results and contribution predicted held-out
 *  wins as well as the earlier fitted mix, with no part over ~37% of the score. */
export function playParts(championId: number, stats: MyStats, seconds: number): { results: number[]; contribution: number[] } | null {
  const build = buildOf(stats);
  if (!build || seconds < 300 || stats.totalDamageTaken === undefined) return null;
  const v = perMinute(stats, seconds);
  const usual = M.builds[build];
  const c = M.champions[String(championId)]?.[build];
  const n = c ? c[0] : 0;
  const k = v.length;
  const z = v.map((x, i) => {
    const mean = ((c ? c[i + 1] * n : 0) + M.k * usual[i]) / (n + M.k);
    const sq = ((c ? c[i + 1 + k] * n : 0) + M.k * usual[i + k]) / (n + M.k);
    return (x - mean) / Math.sqrt(Math.max(sq - mean * mean, 1e-9));
  });
  const role = M.roles[String(championId)] ?? [1, 1, 1];
  const sum = role[0] + role[1] + role[2];
  return {
    results: [z[3], -z[4]],
    contribution: [0, 1, 2].map((i) => (z[i] * role[i] * 3) / sum),
  };
}
