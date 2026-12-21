import "server-only";
import { championAugmentPool } from "./augment-builds";
import { rarityByStage } from "./estimates";
import { pairChance, rarityOf, type AugmentRules, type Rarity } from "./pair-odds";
import { readRepoJson } from "./repo-data";
import { offeredRounds } from "./roll-odds";

/** For a champion: the chance a game offers both augments of a pair (lib/pair-odds.ts), with its own pool's sizes. */
export function championPairOdds(alias: string): ((a: number, b: number) => number | null) {
  const rules = readRepoJson<AugmentRules & { tiers?: Record<string, string> }>("guide/augment_rules.json");
  const stages = rarityByStage();
  if (!rules?.tiers || !stages.length) return () => null;
  const tiers = rules.tiers;
  const pools: Partial<Record<Rarity, number>> = {};
  for (const id of championAugmentPool(alias)) {
    const t = tiers[String(id)];
    if (t) pools[rarityOf(t)] = (pools[rarityOf(t)] ?? 0) + 1;
  }
  return (a, b) => {
    const ta = tiers[String(a)];
    const tb = tiers[String(b)];
    return ta && tb ? pairChance(ta, tb, rules, stages, pools, [offeredRounds(a), offeredRounds(b)]) : null;
  };
}
