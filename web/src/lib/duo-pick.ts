// "Best pairs" (Nico 2026-11-25: "show more variety, not the same champ repeatedly, just their best"): the pairs by
// win rate boost, best first, keeping a pair only when neither champion is already in a kept pair. So each champion
// shows up once, with its best partner still free. Used by Home's Best duos card; "All pairs" keeps every pair.
export function bestPairs<T extends { a: string; b: string; delta: number }>(rows: T[], n = Infinity): T[] {
  const used = new Set<string>();
  const out: T[] = [];
  for (const r of [...rows].sort((x, y) => y.delta - x.delta)) {
    if (out.length >= n) break;
    if (used.has(r.a) || used.has(r.b)) continue;
    used.add(r.a);
    used.add(r.b);
    out.push(r);
  }
  return out;
}

/** A pair only counts as a teammate once the champion has the other in at least this share of its games (champion
 *  pages' Best teammates and the Duos tab's best partners). */
export const MIN_PAIR_PICK = 0.008;

export type BestMate = { id: string; delta: number; pick: number; games: number | null; why: string };
export type MatesRow = { c: string; delta: number; games: number | null; mates: BestMate[] };

/** The Duos tab's default view (Nico 2026-11-28, option B of the duo display review): one row per champion with its
 *  `k` best teammates by win rate boost, best first, the same teammates its champion page lists first. Partners can
 *  appear in many rows, so no champion loses its best partner to a pair higher up (the old one-pair-per-champion view
 *  left 43 of 173 champions out and gave most of the rest a lesser partner). Rows go by their best partner's boost. */
export function bestMates<
  T extends { a: string; b: string; delta: number; pick_rate: number; pick_rate_b?: number; games: number | null; why?: string },
>(rows: T[], k = 3, minPick = MIN_PAIR_PICK): MatesRow[] {
  const by = new Map<string, BestMate[]>();
  const add = (c: string, m: BestMate) => (by.get(c) ?? by.set(c, []).get(c)!).push(m);
  for (const r of rows) {
    const why = r.why ?? "";
    add(r.a, { id: r.b, delta: r.delta, pick: r.pick_rate, games: r.games, why });
    // Files from before pick_rate_b keep every pair for the second champion.
    add(r.b, { id: r.a, delta: r.delta, pick: r.pick_rate_b ?? minPick, games: r.games, why });
  }
  const out: MatesRow[] = [];
  for (const [c, all] of by) {
    const mates = all
      .filter((m) => m.pick >= minPick)
      .sort((x, y) => y.delta - x.delta)
      .slice(0, k);
    if (mates.length) out.push({ c, delta: mates[0].delta, games: mates[0].games, mates });
  }
  return out.sort((x, y) => y.delta - x.delta);
}
