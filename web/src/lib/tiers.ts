// Champion stats over a chosen set of patches, plus each champion's DeepScore and tier (lib/deepscore.ts).
//
// Game counts aren't published, so a champion's sample size is estimated from pick rate × days:
// that's proportional to how many games they appear in. Across several patches, each older patch's
// games count for RECENT times the next one's, so a buff or nerf shows up quickly. DeepScore then ranks on
// the expected win rate next patch at the low end of its likely range, with settings fitted on past
// patches (lib/deepscore.ts FIT). Without them it falls back to the old rule: pulled toward the range's
// average by a beta prior worth PRIOR_STRENGTH "median champions' worth" of games.

import augmentNames from "@/data/augment-names.json";
import { DEEPSCORE_HELP, FIT, gradeAgainst, lowerBound, nextPatch, trueSpread, type Noise } from "./deepscore";
import { TIER_CUTS } from "./deepscore-scale";

const AUGS = augmentNames as Record<string, string>;

export type PatchRow = {
  patch: string;
  days: number;
  name: string;
  win_rate: number;
  pick_rate: number;
  damage: number | null;
  tank: number | null;
  kp: number | null;
  dead: number | null;
  /** The champion's most common augment ids that patch, comma separated. */
  augs: string;
};

export type ChampStats = {
  name: string;
  tier: string;
  /** 0-100, 50 is average (lib/deepscore.ts). */
  deepScore: number;
  /** Low end of the likely win rate, which DeepScore ranks on. */
  score: number;
  /** Expected win rate next patch if nothing about the champion changes, and its 80% range (fitted settings,
   *  lib/deepscore.ts FIT). Meant for a single patch: the backtest predicts from the latest patch alone. */
  next?: number;
  next_lo?: number;
  next_hi?: number;
  win_rate: number;
  pick_rate: number;
  damage: number | null;
  tank: number | null;
  kp: number | null;
  dead: number | null;
  patches: number;
  /** Est. share of all games (pick rate × days, normalised to the chosen range). */
  share: number;
  /** Effective games behind win_rate, for its 95% range (lib/stats.ts); only when matches per patch are given.
   *  With older patches weighted down, it's (Σ games × weight)² / Σ games × weight², a little under the raw total. */
  sample?: number;
  top_augments: string;
  /** Set on a build row (TierSplits): the champion page's build style it stands for ("ap", "enchanter"...). */
  build?: string;
  /** A build row's share of the champion's builds (estimated from its items). */
  build_share?: number;
  /** A build row's champion-wide win rate, for the change column. */
  champ_win_rate?: number;
};

/** Champions whose builds get their own rows (data/estimates/tier_splits.json): by champion name, each build's style,
 *  share of the champion's builds and win-rate lead over the champion's average build (estimated). */
export type TierSplits = Record<string, { style: string; share: number; lead: number }[]>;

/** Least DeepScore gap between a champion's best and worst build for each to get its own row (Nico 2026-11-28 picked
 *  "own row per build"; research/tier-list-build-split: at 8, the 16.23 list splits 8 champions, Karma's enchanter
 *  build 80 vs AP 35, while Ashe's crit and AP builds, 27 and 25, stay one row). */
export const SPLIT_GAP = 8;

/** Pseudo-games per champion of median popularity; the prior is worth a quarter of that. */
const MEDIAN_GAMES = 1000;
const PRIOR_STRENGTH = 0.25;

/** Weight of each older patch's games relative to the next newer one. */
const RECENT = 0.5;

/** "{live}+": the patch before counts as at most this many games, a prior the live patch's own games soon outweigh.
 *  Half of its millions of games outweighed the live patch's for weeks (research/pool-change/pool_change.py,
 *  2026-11-27, 4 patch pairs, simulated early-patch samples, target the live patch's final win rate): mean error
 *  0.33 pt at 10,000 live games with this cap vs 0.50 pt with half weight, 0.12 vs 0.20 at 100,000, and best of
 *  3,000 / 10,000 / 30,000 / 100,000 at every sample size from 3,000 games up. */
export const PRIOR_GAMES = 10_000;

export const TIER_HELP = DEEPSCORE_HELP;

const weighted = (pairs: [number | null, number][]) => {
  let sum = 0;
  let w = 0;
  for (const [v, wt] of pairs) {
    if (v === null || !Number.isFinite(v)) continue;
    sum += v * wt;
    w += wt;
  }
  return w > 0 ? sum / w : null;
};

/** `matches`: estimated matches behind each patch's numbers (lib/sample.ts), to give each champion's `sample`. */
/** `ownDays`: a champion's pick rate counts only the days of the patches it has rows for (the Tier List's "16.23+" view
 *  leaves out a champion's earlier patch when its win rate moved sharply, ChampionTiers). */
export function champStats(
  rows: PatchRow[],
  patches: Set<string>,
  matches?: Record<string, number>,
  ownDays = false,
  /** Most games an older patch counts as (PRIOR_GAMES), for "{live}+"; needs `matches`. */
  priorCap?: number,
  /** Build rows (tier_splits.json): a listed champion whose builds' DeepScores differ by SPLIT_GAP or more shows one
   *  row per build instead of its own, each on the champions' scale so no other champion's score moves. */
  splits?: TierSplits,
  /** Least DeepScore gap for a champion's builds to get their own rows; 0 always splits (champion page build tabs). */
  minGap = SPLIT_GAP,
): ChampStats[] {
  const picked = rows.filter((r) => patches.has(r.patch));
  const totalDays = [...new Set(picked.map((r) => `${r.patch}:${r.days}`))].reduce((d, k) => d + Number(k.split(":")[1]), 0);
  // Patches newest first, to weigh older ones down.
  const order = [...new Set(picked.map((r) => r.patch))].reverse();
  const recency = new Map(order.map((p, i) => [p, RECENT ** i]));
  const byChamp = new Map<string, PatchRow[]>();
  for (const r of picked) byChamp.set(r.name, [...(byChamp.get(r.name) ?? []), r]);

  const base = [...byChamp].map(([name, rs]) => {
    const g = rs.map((r) => r.pick_rate * r.days);
    // With a cap (priorCap), weights are real games (pick rate × matches) and an older patch counts as at most
    // priorCap of them; the live patch always counts fully. Otherwise pick rate × days at RECENT per patch back.
    const capped = priorCap !== undefined && rs.every((r) => r.pick_rate * (matches?.[r.patch] ?? 0) > 0);
    const rec = (r: PatchRow) => {
      const base = recency.get(r.patch) ?? 1;
      const real = r.pick_rate * (matches?.[r.patch] ?? NaN);
      return capped && base < 1 ? Math.min(base, priorCap! / real) : base;
    };
    const w = rs.map((r, i) => (capped ? r.pick_rate * matches![r.patch] : g[i]) * rec(r));
    const latest = rs[rs.length - 1]; // rows arrive oldest patch first (no .at(): older Safari lacks it)
    const games = g.reduce((a, b) => a + b, 0);
    // Real games per patch (pick rate × matches), weighted like the win rate.
    let sw = 0;
    let sw2 = 0;
    for (const r of rs) {
      const real = r.pick_rate * (matches?.[r.patch] ?? NaN);
      const k = rec(r);
      sw += real * k;
      sw2 += real * k * k;
    }
    return {
      name,
      games,
      ...(matches && sw2 > 0 ? { sample: (sw * sw) / sw2 } : {}),
      win_rate: weighted(rs.map((r, i) => [r.win_rate, w[i]]))!,
      pick_rate: (() => {
        const days = ownDays ? rs.reduce((d, r) => d + r.days, 0) : totalDays;
        return days ? games / days : 0;
      })(),
      damage: weighted(rs.map((r, i) => [r.damage, w[i]])),
      tank: weighted(rs.map((r, i) => [r.tank, w[i]])),
      kp: weighted(rs.map((r, i) => [r.kp, w[i]])),
      dead: weighted(rs.map((r, i) => [r.dead, w[i]])),
      patches: rs.length,
      top_augments: latest.augs
        .split(",")
        .map((id) => AUGS[id.trim()])
        .filter(Boolean)
        .join(", "),
    };
  });
  if (!base.length) return [];

  const sortedGames = base.map((b) => b.games).sort((a, b) => a - b);
  const median = sortedGames[Math.floor(sortedGames.length / 2)] || 1;
  const mean = weighted(base.map((b) => [b.win_rate, b.games])) ?? 0.5;
  const prior = MEDIAN_GAMES * PRIOR_STRENGTH;
  const allGames = base.reduce((a, b) => a + b.games, 0) || 1;

  const fit = FIT.champions;
  // Sampling noise, when real game counts are known: matters only for a champion with very few games.
  const vOf = (b: (typeof base)[number]) =>
    "sample" in b && b.sample && b.sample > 0 ? (b.win_rate * (1 - b.win_rate)) / b.sample : 0;
  const tau2 = trueSpread(
    base.map((b) => b.win_rate),
    base.map(vOf),
  );
  const scoreOf = (b: (typeof base)[number]) => {
    const share = b.games / allGames;
    if (!fit) return { ...b, share, score: lowerBound(b.win_rate, (b.games / median) * MEDIAN_GAMES, mean, prior) };
    const v = vOf(b);
    const noise: Noise | undefined = v > 0 ? { v, tau2 } : undefined;
    const { est, sd } = nextPatch(b.win_rate, b.games / median, mean, fit, noise);
    const half = fit.q80 * sd;
    return { ...b, share, score: est - sd, next: est, next_lo: est - half, next_hi: est + half };
  };
  const scored = base.map(scoreOf);
  const ref = scored.map((b) => b.score);
  // Build rows: the champion's win rate plus the build's lead, on the build's share of its games, scored the same way.
  const listed: (ReturnType<typeof scoreOf> & { build?: string; build_share?: number; champ_win_rate?: number })[] = scored.flatMap((c, i) => {
    const list = splits?.[c.name];
    const champ = base[i];
    if (!list || list.length < 2) return [c];
    const builds = list.map((b) => ({
      ...scoreOf({
        ...champ,
        games: champ.games * b.share,
        pick_rate: champ.pick_rate * b.share,
        win_rate: champ.win_rate + b.lead,
        ...("sample" in champ && champ.sample ? { sample: champ.sample * b.share } : {}),
      }),
      build: b.style,
      build_share: b.share,
      champ_win_rate: champ.win_rate,
    }));
    const ds = gradeAgainst(builds.map((b) => b.score), ref).map((g) => g.deepScore);
    return Math.max(...ds) - Math.min(...ds) >= minGap ? builds : [c];
  });
  listed.sort((a, b) => b.score - a.score);
  const grades = gradeAgainst(listed.map((b) => b.score), ref);
  const edges = tierEdges(listed.map((b) => b.score), ref);
  return listed.map(({ games, ...rest }, i) => {
    void games;
    return { ...rest, ...grades[i], tier_edge: edges[i] };
  });
}

/** A tier line closer than this (win-rate points) makes a tier "borderline" (research/confidence/tier_holds.py,
 *  2026-11-27: over 25 past patches, champions within 0.25 pt of a tier line kept their tier 57% of the time next
 *  patch, 0.25-0.5 pt 71%, 1+ pt 87%; 0.25 marks about 1 champion in 6, 0.5 would mark 1 in 3). */
export const TIER_EDGE_PTS = 0.25;

/** For each score: the neighbouring tier whose line is within TIER_EDGE_PTS, or null. Same z-score cuts as grade(). */
export function tierEdges(values: number[], ref: number[] = values): (string | null)[] {
  if (!values.length || !ref.length) return [];
  const mean = ref.reduce((a, b) => a + b, 0) / ref.length;
  const sd = Math.sqrt(ref.reduce((a, b) => a + (b - mean) ** 2, 0) / ref.length) || 1;
  const lines = TIER_CUTS.slice(0, -1).map(([, min], j) => ({ at: mean + ((min - 50) / 15) * sd, above: TIER_CUTS[j][0], below: TIER_CUTS[j + 1][0] }));
  return values.map((v) => {
    const near = lines.filter((l) => Math.abs(v - l.at) * 100 < TIER_EDGE_PTS).sort((x, y) => Math.abs(v - x.at) - Math.abs(v - y.at))[0];
    return near ? (v >= near.at ? near.below : near.above) : null;
  });
}

/** "{live}+" champion numbers, the default since 2026-12-11 (Nico: "Can the single patch things move to multipatch?";
 *  overrides the 2026-11-28 options audit): plusRows scored by champStats with the earlier patch capped at PRIOR_GAMES,
 *  then the live patch's own pick rate (popularity stays live). Backtest on 101's daily snapshots, every patch since
 *  15.22, days 1-7 held out against the rest of the patch (research/pooling/tiers-pool-bt-2026-12-11.py): ties live
 *  only on every day (0.638 vs 0.638 RMS pts on day 1, 0.580 vs 0.580 day 4); sample-size (drift) weights tie too,
 *  fixed half weight uncapped is worse (0.658). Without `before` (or its rows) it is the live patch alone. */
export function livePlusStats(
  rows: PatchRow[],
  live: string,
  before: string | undefined,
  matches?: Record<string, number>,
  reset?: Iterable<string>,
  splits?: TierSplits,
): ChampStats[] {
  if (!before || !matches?.[before] || !matches?.[live] || !rows.some((r) => r.patch === before))
    return champStats(rows, new Set([live]), matches, false, undefined, splits);
  const livePick = new Map(rows.filter((r) => r.patch === live).map((r) => [r.name, r.pick_rate]));
  return champStats(plusRows(rows, live, before, matches, reset), new Set([live, before]), matches, true, PRIOR_GAMES, splits)
    .filter((c) => livePick.has(c.name))
    .map((c) => ({ ...c, pick_rate: livePick.get(c.name)! * (c.build_share ?? 1) }));
}

/** The "{live}+" rows (Nico 2026-11-24, like the augment list's switch from #643): the live patch's rows plus the patch
 *  before's, except a champion whose win rate moved by more than 4 standard errors between the two (a big buff or nerf),
 *  who keeps the live patch alone, and a champion whose augment pool changed (`reset`). Pass to champStats with both
 *  patches, ownDays and PRIOR_GAMES, so the earlier patch counts at half weight per game up to PRIOR_GAMES games. */
export function plusRows(
  rows: PatchRow[],
  live: string,
  before: string,
  matches?: Record<string, number>,
  /** Champions whose augment pool changed between the two patches (lib/pool-change.ts): live patch only. */
  reset?: Iterable<string>,
): PatchRow[] {
  const fresh = new Set(reset ?? []);
  const liveRows = new Map(rows.filter((r) => r.patch === live).map((r) => [r.name, r]));
  const agree = (r: PatchRow) => {
    const l = liveRows.get(r.name);
    if (!l) return false;
    const nL = l.pick_rate * (matches?.[live] ?? 0);
    const nP = r.pick_rate * (matches?.[before] ?? 0);
    if (!nL || !nP) return true;
    const p = (l.win_rate + r.win_rate) / 2;
    return Math.abs(l.win_rate - r.win_rate) <= 4 * Math.sqrt(p * (1 - p) * (1 / nL + 1 / nP));
  };
  return rows.filter((r) => r.patch === live || (r.patch === before && !fresh.has(r.name) && agree(r)));
}
