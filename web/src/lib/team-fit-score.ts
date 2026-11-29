// "Best pick for your team": ranks champions for a team from public live stats only (lib/team-fit.ts builds the
// data, /data/team-fit.json serves it to the Tier List and the desktop app). Pure, so the site and the app score alike.
//
// A pick's score, in win-rate points: the champion's expected win rate over 50% (DeepScore's next-patch estimate).
// Its synergy with each ally already on the team is worked out too, as context, but doesn't move the ranking. Synergy is the Duos tab's Win rate boost for that exact pair,
// else the boost of the two champions' archetypes (Enchanter + Marksman), averaged over their subclasses, so two
// marksmen or a team with no frontline show up even for pairs the stats don't list. Ranking only: the duo list
// leans to pairs that do well together, so the synergy part is a guide, not a promised gain.

export type TeamFitData = {
  patch: string | null;
  /** alias -> [expected win rate, archetypes] */
  champions: Record<string, [number, string[]]>;
  /** "A B" (aliases sorted) -> Win rate boost */
  pairs: Record<string, number>;
  /** "X+Y" (archetypes sorted) -> boost */
  archetypes: Record<string, number>;
  /** alias -> numeric champion id, for the desktop app's champion select (which reports ids) */
  ids?: Record<string, number>;
  /** Skill brackets on the live patch, when it has them: bracket -> alias -> expected win rate (same scoring as
   *  `champions`, on that bracket's games). The public app's strength toggle; All players stays `champions`. */
  brackets?: Partial<Record<"casual" | "mid" | "high", Record<string, number>>>;
  /** The patch the brackets come from (the live one, or the one before until the live one has them). */
  bracketPatch?: string | null;
  /** Expected pair synergy of two champions drawn by pick rate on the live patch (win-rate points / 100). Listed pairs
   *  lean positive, so the raw sum of a team's ten pairs reads about +2.4 pts for an average team; Team edge subtracts
   *  this per pair so 0 is an average team (archive check 2026-11-28, research/team-edge). */
  pairMean?: number;
  /** Who should build anti-heal or Serpent's Fang (research/antiheal): alias -> score 0-100 (how often the champion's
   *  damage reaches enemies before they die in real games, as a percentile), the Grievous Wounds item each champion's
   *  players buy most, Serpent's Fang scores for AD champions (melee cut 50%, ranged 35%), and those items' names and icons. */
  buildWho?: {
    antiheal: Record<string, number>;
    item: Record<string, number>;
    fang: Record<string, number>;
    items: Record<number, { name: string; icon?: string }>;
  };
};

export type PairPart = { ally: string; boost: number; exact: boolean };
export type Pick = {
  id: string;
  score: number;
  strength: number;
  fit: number;
  parts: PairPart[];
};

export const SERPENTS_FANG = 6695;

/** Who on the team should build anti-heal or Serpent's Fang: the listed champion with the highest score (Fang: AD
 *  champions only), or null when none of them is scored. */
export function bestApplier(d: TeamFitData, team: string[], kind: "antiheal" | "fang"): string | null {
  const scores = d.buildWho?.[kind];
  if (!scores) return null;
  let best: string | null = null;
  for (const id of team) if (scores[id] !== undefined && (best === null || scores[id] > scores[best])) best = id;
  return best;
}

/** The n best and n worst champions for anti-heal or Serpent's Fang, best first and worst first. */
export function applierEnds(d: TeamFitData, kind: "antiheal" | "fang", n = 10): { top: string[]; bottom: string[] } {
  const scores = d.buildWho?.[kind] ?? {};
  const order = Object.keys(scores).sort((a, b) => scores[b] - scores[a] || a.localeCompare(b));
  return { top: order.slice(0, n), bottom: order.slice(-n).reverse() };
}

export const pairKey = (a: string, b: string) => [a, b].sort().join(" ");

export function pairBoost(
  d: TeamFitData,
  a: string,
  b: string,
): { boost: number; exact: boolean } {
  const exact = d.pairs[pairKey(a, b)];
  if (exact !== undefined) return { boost: exact, exact: true };
  const as = d.champions[a]?.[1] ?? [];
  const bs = d.champions[b]?.[1] ?? [];
  let sum = 0;
  let n = 0;
  for (const x of as)
    for (const y of bs) {
      const v = d.archetypes[[x, y].sort().join("+")];
      if (v !== undefined) {
        sum += v;
        n += 1;
      }
    }
  return { boost: n ? sum / n : 0, exact: false };
}

/** Team edge (champion select, both apps): the five champions' strength over 50% plus their ten pair synergies,
 *  each pair measured against the average pair (`pairMean`), in win-rate points / 100. 0 = an average team. Checked on
 *  1,250 archive games with each game's own patch: 1 pt of edge = 1.00 pt of win rate (95% CI 0.74-1.28). */
export function teamEdge(d: TeamFitData, team: string[], strength = (a: string) => d.champions[a][0]): number {
  const pm = d.pairMean ?? 0;
  let v = 0;
  team.forEach((a, i) => {
    v += strength(a) - 0.5;
    for (const b of team.slice(i + 1)) v += pairBoost(d, a, b).boost - pm;
  });
  return v;
}

/** Ranks `options` (every champion when empty) for a team that already has `allies`; best first.
 *  `fit` is measured against the average champion's fit with the same team (listed pairs lean positive, so the raw
 *  sum would flatter every pick), and each pair's `boost` against the average champion's pair with that ally. */
export function rankPicks(
  d: TeamFitData,
  allies: string[],
  options: string[] = [],
): Pick[] {
  const team = allies.filter((a) => d.champions[a]);
  const others = Object.keys(d.champions).filter((id) => !team.includes(id));
  const avg = new Map(
    team.map((a) => [
      a,
      others.reduce((s, id) => s + pairBoost(d, id, a).boost, 0) /
        (others.length || 1),
    ]),
  );
  const pool = (options.length ? options : others).filter(
    (id) => d.champions[id] && !team.includes(id),
  );
  return pool
    .map((id) => {
      const strength = d.champions[id][0] - 0.5;
      const parts = team.map((ally) => {
        const p = pairBoost(d, id, ally);
        return { ally, boost: p.boost - (avg.get(ally) ?? 0), exact: p.exact };
      });
      const fit = parts.reduce((s, p) => s + p.boost, 0);
      // Ranked on strength alone: tested on held-out games, adding pair or archetype fit didn't predict the
      // winner any better than each champion's own strength (it slightly hurt). Fit stays as context only.
      return { id, score: strength, strength, fit, parts };
    })
    .sort((x, y) => y.score - x.score);
}
