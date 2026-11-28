// Practice game mechanics, shared by the owner's practice page (scripts/practice-sim, bundled into the page) and the
// headless self-play bug hunt (tests/unit/engine-selfplay.test.ts), so both play the same game. Pure and engine-free:
// the engine's tier odds and offer weights are passed in.
//
// Timing (12,570 players of the owner's archived Mayhem lobbies, all ten players, patches 16.1-16.23, aggregates only,
// as tests/unit/engine-games.test.ts): level at each minute and the time of the 1st-6th finished legendary as
// 10th/50th/90th percentiles. Augment screens: levels 1/7/11/15, three cards of one tier, one reroll per card, a card
// shown once never comes back (League Wiki).

export const LEVEL_BY_MIN: [number, number, number][] = [[1, 1, 1], [3, 3, 3], [4, 4, 4], [5, 5, 5], [6, 6, 7], [7, 7, 8], [8, 8, 9], [9, 9, 10], [9, 10, 11],
  [10, 11, 12], [11, 12, 13], [12, 13, 14], [13, 14, 15], [14, 14, 15], [14, 15, 16], [15, 16, 17], [16, 17, 18], [17, 18, 18], [17, 18, 18]];
export const LEGENDARY_AT: [number, number, number][] = [[176, 238, 347], [382, 491, 617], [582, 716, 850], [761, 897, 1004], [889, 1035, 1157], [943, 1119, 1292]];
export const GAME_LENGTH: [number, number, number] = [765, 1054, 1408];
export const AUGMENT_LEVELS = [1, 7, 11, 15];
export const TIERS = ["silver", "gold", "prismatic"] as const;
export const PACES: Record<string, number> = { slow: 0.15, typical: 0.5, fast: 0.85 };

export type Rng = () => number;
/** mulberry32: a seeded random source, so a self-play game can be played again from its seed. */
export function rng(seed: number): Rng {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A value at percentile u (0-1) from 10th/50th/90th percentiles, linear between and a little past them. */
export const at = ([a, b, c]: [number, number, number], u: number) => (u < 0.5 ? a + (b - a) * ((u - 0.1) / 0.4) : b + (c - b) * ((u - 0.5) / 0.4));
export const levelAt = (t: number, u: number) => Math.max(1, Math.min(18, Math.round(at(LEVEL_BY_MIN[Math.min(LEVEL_BY_MIN.length - 1, Math.floor(t / 60))], u))));
/** When the nth finished legendary (0-based) is bought at pace u, in seconds; null past the sixth. */
export const legendaryAt = (n: number, u: number) => (n < LEGENDARY_AT.length ? at(LEGENDARY_AT[n], u) : null);

export function wpick<T>(list: T[], w: (x: T) => number, r: Rng): T {
  let x = r() * list.reduce((s, p) => s + w(p), 0);
  for (const p of list) if ((x -= w(p)) <= 0) return p;
  return list[list.length - 1];
}
export const shuffle = <T,>(a: T[], r: Rng): T[] => {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

type TierOdds = { second: Record<string, Record<string, number>>; next: Record<string, Record<string, number>>; later: Record<string, number> };
/** The tier of the next screen, given the tiers of the screens before it (the engine's TIER_ODDS: screen 1 uses
 *  `later`, screen 2 `second` of screen 1, then `next` of the screen before). */
export function screenTier(prev: string[], odds: TierOdds, r: Rng): string {
  const n = prev.length;
  const o = n === 0 ? odds.later : n === 1 ? odds.second[prev[0]] ?? odds.later : odds.next[prev[n - 1]] ?? odds.later;
  return wpick(TIERS.filter((t) => (o[t] ?? 0) > 0), (t) => o[t], r);
}

/** The cards a screen of `tier` can draw: the champion's own augments of that tier (pool, in the data's order) that
 *  aren't gone (taken, already shown, on screen) or locked. */
export function cardPool(pool: number[], tierOf: (id: number) => string, tier: string, gone: Set<number>, locked: (id: number) => boolean = () => false): number[] {
  return pool.filter((id) => tierOf(id) === tier && !gone.has(id) && !locked(id));
}
export function drawCard(pool: number[], weight: (id: number) => number, r: Rng): number | null {
  return pool.length ? wpick(pool, weight, r) : null;
}
/** Three cards for a screen, each drawn without the ones before it. */
export function drawScreen(pool: number[], weight: (id: number) => number, r: Rng, cards = 3): number[] {
  const out: number[] = [];
  for (let i = 0; i < cards; i++) {
    const id = drawCard(pool.filter((x) => !out.includes(x)), weight, r);
    if (id !== null) out.push(id);
  }
  return out;
}
