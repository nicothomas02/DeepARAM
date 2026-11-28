import data from "@/data/kit-interactions.json";
import wiki from "@/data/kit-interactions-wiki.json";

// Champion and augment interactions that hinge on the champion's own kit (data/kit-interactions.json),
// written and checked by hand, plus rows generated from the wiki's ability data and augment notes
// (data/kit-interactions-wiki.json from data/wiki/kit_facts.py: Jeweled Gauntlet and Bracelet do nothing for an
// ability that can already crit). A champion page shows one only while that champion's players take the
// augment, so every row stays practical on the live patch.

/** confirmed: covered by data/cook-builds/MECHANICS.md or the wiki; the rest are shown as unverified. */
export type KitInteraction = { champion: string; augment: number; keys: string[]; text: string; confirmed?: boolean; source?: string };

const HAND = (data as { interactions: KitInteraction[] }).interactions;
const pairKey = (x: KitInteraction) => `${x.champion.toLowerCase()}/${x.augment}`;
const handPairs = new Set(HAND.map(pairKey));
// A hand-written row for the same champion and augment wins over a generated one.
const ALL = [...HAND, ...(wiki as { interactions: KitInteraction[] }).interactions.filter((x) => !handPairs.has(pairKey(x)))];

// Below this share of the champion's games an augment counts as not taken.
export const MIN_INTERACTION_PICK = 0.02;

export const allKitInteractions = (): KitInteraction[] => ALL;

/** The champion's interactions whose augment its players take, most taken first, with that pick rate. */
export function kitInteractions(
  alias: string,
  taken: { id: number; pickRate: number }[],
): (KitInteraction & { pickRate: number })[] {
  const pick = new Map(taken.map((a) => [a.id, a.pickRate]));
  const key = alias.toLowerCase();
  return ALL.filter((x) => x.champion.toLowerCase() === key && (pick.get(x.augment) ?? 0) >= MIN_INTERACTION_PICK)
    .map((x) => ({ ...x, pickRate: pick.get(x.augment) ?? 0 }))
    .sort((a, b) => b.pickRate - a.pickRate);
}
