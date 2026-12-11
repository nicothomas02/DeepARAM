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
  builds: Record<string, number[]>;
  champions: Record<string, Record<string, number[]>>;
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

/** One game's play score in log-odds (0 = that champion+build's usual game; +0.5 is roughly 12 win-rate points),
 *  or null when the game is too short or has no build to compare against. */
export function playScore(championId: number, stats: MyStats, seconds: number): number | null {
  const build = buildOf(stats);
  if (!build || seconds < 300 || stats.totalDamageTaken === undefined) return null;
  const mins = seconds / 60;
  const v = [
    stats.totalDamageDealtToChampions / mins / 1000,
    (stats.totalDamageTaken ?? 0) / mins / 1000,
    (stats.totalHeal ?? 0) / mins / 1000,
    (stats.kills + stats.assists) / mins,
    stats.deaths / mins,
  ];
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
