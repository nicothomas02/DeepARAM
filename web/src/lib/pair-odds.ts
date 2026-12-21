// The chance a game offers you both augments of a pair, so you can take both (Nico 2026-12-06: "show chances of
// getting augments for the combinations"). Estimated and generic, for any two augments:
//
//   A game has n selections (guide/augment_rules.json `levels`, 4). Selection s is of rarity R with chance r[s][R]
//   (estimates.json rarity_odds.by_stage, fitted from real games). A selection of rarity R shows `cards` augments
//   and each slot can be rerolled `rerollsPerSlot` times, so with every reroll used a given augment of R shows with
//   chance o[R] = min(1, cards × (1 + rerollsPerSlot) / pool[R]), where pool[R] is how many augments of R the champion
//   can be offered (its Mayhem pool; augment_rules.json's whole pool when unknown: 71 Silver → 8.45%).
//   So augment X shows in selection s with q[X][s] = r[s][R(X)] × o[R(X)], independently from selection to selection.
//   You take one augment a selection, so getting both needs A in one selection and B in another:
//   P = Σ over every outcome of the n selections (each: neither, A, B, or both shown) of its chance, counting the
//   outcomes where A and B show in two different selections. Inside one selection A and B are treated as independent.
// Since 2026-12-21 each augment only counts at the picks real players take it at (lib/roll-odds.ts offeredRounds).
// It leaves out offer weights, headliners and that a taken augment isn't offered again, so it is a rough guide.

export type Rarity = "Silver" | "Gold" | "Prismatic";
export type AugmentRules = { cards: number; rerollsPerSlot: number; odds: Partial<Record<Rarity, { pool: number }>> };

export const rarityOf = (r: string): Rarity => (r[0].toUpperCase() + r.slice(1).toLowerCase()) as Rarity;

/** One augment's chance to show in a selection of its rarity, every reroll used. */
export function offerChance(rules: AugmentRules, rarity: Rarity, pools?: Partial<Record<Rarity, number>>): number {
  const pool = pools?.[rarity] || rules.odds[rarity]?.pool;
  if (!pool) return 0;
  return Math.min(1, (rules.cards * (1 + rules.rerollsPerSlot)) / pool);
}

/** Chance a game offers both augments in two different selections (so both can be taken). */
export function pairChance(
  a: string,
  b: string,
  rules: AugmentRules,
  byStage: Partial<Record<Rarity, number>>[],
  pools?: Partial<Record<Rarity, number>>,
  /** The augment picks (1-4) each can show up at (lib/roll-odds.ts offeredRounds); every pick when left out. */
  rounds?: [number[]?, number[]?],
): number {
  const ra = rarityOf(a);
  const rb = rarityOf(b);
  const at = (k: number, r?: number[]) => (!r || r.includes(k + 1) ? 1 : 0);
  const qa = byStage.map((s, k) => (s[ra] ?? 0) * offerChance(rules, ra, pools) * at(k, rounds?.[0]));
  const qb = byStage.map((s, k) => (s[rb] ?? 0) * offerChance(rules, rb, pools) * at(k, rounds?.[1]));
  // Walk the selections keeping the chance of each state: whether A has shown, whether B has shown, and whether some
  // earlier selection showed both at once (then a later one showing either completes the pair).
  // state key: [aSeen, bSeen, bothOnlyTogether] → chance; success is absorbing.
  let done = 0;
  let st = new Map<string, number>([["000", 1]]);
  byStage.forEach((_, s) => {
    const next = new Map<string, number>();
    const add = (k: string, v: number) => next.set(k, (next.get(k) ?? 0) + v);
    const outcomes: [boolean, boolean, number][] = [
      [false, false, (1 - qa[s]) * (1 - qb[s])],
      [true, false, qa[s] * (1 - qb[s])],
      [false, true, (1 - qa[s]) * qb[s]],
      [true, true, qa[s] * qb[s]],
    ];
    for (const [k, v] of st) {
      const [sa, sb, tog] = [k[0] === "1", k[1] === "1", k[2] === "1"];
      for (const [ia, ib, p] of outcomes) {
        if (!p) continue;
        // Both now taken in different selections: A before and B now, B before and A now, or both shown together
        // before (only one taken) and either now.
        const ok = (sa && ib) || (sb && ia) || (tog && (ia || ib));
        if (ok) {
          done += v * p;
          continue;
        }
        const na = sa || (ia && !ib);
        const nb = sb || (ib && !ia);
        const ntog = tog || (ia && ib && !sa && !sb);
        add(`${+na}${+nb}${+ntog}`, v * p);
      }
    }
    st = next;
  });
  return done;
}
