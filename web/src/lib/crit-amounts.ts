// Bonus crit for the champion page's crit picker (components/champion/CritPicker.tsx): what each crit augment and
// Stat Anvil shard gives. No engine import, so the page carries only these numbers until the picker is used.

/** Crit chance each crit augment gives (simulator/data/augments.json stats.crit, verified there). */
export const AUGMENT_CRIT: Record<number, number> = {
  1047: 0.5, // It's Critical
  1048: 0.25, // Jeweled Gauntlet
  1118: 0.25, // Critical Healing
  1328: 0.25, // Critical Rhythm
  2010: 0.25, // Double Tap
  3123: 0.25, // Jeweled Bracelet
  1077: 0.25, // Soul Siphon
  1080: 0.25, // Tank It Or Leave It
  1415: 0.25, // Twin Fire
  1092: 0.25, // Vulnerability
  2009: 0.25, // Zealot
};

/** A Stat Anvil's Critical Shard: 8% crit chance at Silver, 25% at Gold; Prismatic shards give crit damage, not chance
 *  (League wiki, "Stat Bonus (ARAM: Mayhem)"). */
export const ANVIL_CRIT = { silver: 0.08, gold: 0.25 } as const;
/** Augments a Mayhem game gives (1st to 4th pick). */
export const MAX_AUGMENTS = 4;
/** Most shards of one tier the stepper counts. */
export const MAX_SHARDS = 6;
/** The Stat Bonus anvil's item id (its icon and official name). */
export const STAT_ANVIL = 220000;

/** The crit augments of a champion's augment pool, in the pool's order. */
export const critPool = (pool: number[]) => pool.filter((a) => AUGMENT_CRIT[a] !== undefined);

export const critOf = (augments: number[], silver: number, gold: number) =>
  augments.reduce((s, a) => s + (AUGMENT_CRIT[a] ?? 0), 0) + silver * ANVIL_CRIT.silver + gold * ANVIL_CRIT.gold;
