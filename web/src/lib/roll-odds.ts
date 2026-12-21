import "server-only";
import { championAugmentPool } from "./augment-builds";
import { augmentRounds } from "./augment-timing";
import { rarityByStage } from "./estimates";
import { offerChance, rarityOf, type AugmentRules, type Rarity } from "./pair-odds";
import { readRepoJson } from "./repo-data";

// Roll odds (Nico 2026-12-21, idea 5 of his VOD notes): the chance a game offers you an augment at least once, on a
// given champion. The same rough model as the pair odds (lib/pair-odds.ts): each of the four augment picks is of a
// rarity with the real share of that pick's picks (estimates.json rarity_odds.by_stage, from real picks by round since
// 2026-12-21), shows `cards` augments of the champion's pool of that rarity, and each can be rerolled
// `rerollsPerSlot` times. New here: an augment only counts at the picks where real players take it (at least
// ROUND_GATE of its picks there, lib/augment-timing.ts), so a first-two-picks stacker or a 4th-pick Hand of Baron
// doesn't get odds for picks it never shows up at.
//
// Check (16.24, 23,060 champion-augment pairs): the share of a champion's games where players took the augment sits
// under the model's chance to be offered it in 99.4% of pairs (taken about 11% of the times it can be, median); the 142
// over it are by at most 1.4x (offer weights and headliner games, which the model leaves out). Rough guide, labelled so.
export const ROUND_GATE = 0.03;

type Rules = AugmentRules & { tiers?: Record<string, string> };

/** The augment picks (1-4) where real players take this augment; all four without real rounds. */
export function offeredRounds(id: number): number[] {
  const rows = augmentRounds(id);
  const tot = rows.reduce((s, r) => s + r[1], 0);
  if (!tot) return [1, 2, 3, 4];
  const out = rows.filter((r) => r[1] / tot >= ROUND_GATE).map((r) => r[0]);
  return out.length ? out : [1, 2, 3, 4];
}

/** Chance to be offered an augment at least once in a game: with every reroll used, and without rerolling. */
export type RollOdds = { rerolls: number; plain: number; rounds: number[] };

/** Augment id -> its roll odds on this champion (its live pool only); empty without the rules or the stage split. */
export function championRollOdds(alias: string): Map<number, RollOdds> {
  const rules = readRepoJson<Rules>("guide/augment_rules.json");
  const stages = rarityByStage();
  const out = new Map<number, RollOdds>();
  if (!rules?.tiers || !stages.length) return out;
  const tiers = rules.tiers;
  const pool = championAugmentPool(alias);
  const pools: Partial<Record<Rarity, number>> = {};
  for (const id of pool) {
    const t = tiers[String(id)];
    if (t) pools[rarityOf(t)] = (pools[rarityOf(t)] ?? 0) + 1;
  }
  const plainRules = { ...rules, rerollsPerSlot: 0 };
  for (const id of pool) {
    const t = tiers[String(id)];
    if (!t) continue;
    const r = rarityOf(t);
    const rounds = offeredRounds(id);
    const o = offerChance(rules, r, pools);
    const o0 = offerChance(plainRules, r, pools);
    let miss = 1;
    let miss0 = 1;
    stages.forEach((s, k) => {
      if (!rounds.includes(k + 1)) return;
      miss *= 1 - (s[r] ?? 0) * o;
      miss0 *= 1 - (s[r] ?? 0) * o0;
    });
    out.set(id, { rerolls: 1 - miss, plain: 1 - miss0, rounds });
  }
  return out;
}
