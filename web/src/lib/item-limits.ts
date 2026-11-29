import limitsData from "@/data/item-limits.json";

// The game's own "you can own only one of these" rules (Nico 2026-11-23): Lord Dominik's, Mortal Reminder, Serylda's,
// Terminus and Black Cleaver share the Last Whisper group; Sterak's, Maw and Shieldbow share Lifeline; Void Staff,
// Cryptbloom, Terminus and Bloodletter's share Void pen; the Hydras, Immolate items, Spellblade items, Quicksilver...
// From the client's item data (web/scripts/fetch_item_groups.py writes data/item-limits.json). A build never holds
// two items of one group, and a situational item that clashes with a build item replaces it instead of adding.
// Pure, so the shared build engine (lib/engine) uses the same rule.

export type ItemLimit = { group: string; max: number; items: number[] };

/** Mayhem's copies of an item (223031) and the plain item (3031) are the same item for these rules. */
const base = (id: number) => (id >= 100000 ? id % 10000 : id);

/**
 * Groups an augment lifts, and for which items (the augment's wiki text, 2026-11-28): Icathia's Fall "You can now
 * purchase Hollow Radiance and Sunfire Aegis in spite of the item limit imposed by Immolate"; Ultra Hydra "You can now
 * purchase Tiamat, Profane Hydra, Ravenous Hydra, and Titanic Hydra in spite of the item limit imposed by Hydra"
 * (Stridebreaker and Bami's Cinder stay limited). Archive, every player of 12,440 (purchases): 84 of 88 Icathia's Fall
 * holders and 77 of 86 Ultra Hydra holders held all of them; without the augment (or a Transmute that could have
 * rolled it) only 3 players ever held two Immolate items and 3 two Hydras. So the shop enforces these groups unless you
 * took the augment (2026-11-23 they were left unenforced everywhere, so Upgrade Immolate gave Leona Sunfire with Hollow
 * Radiance and Upgrade Ravenous Hydra gave Garen Ravenous with Stridebreaker).
 */
export const LIFTED_BY: Record<string, { by: number[]; items: number[] }> = {
  ImmolateItems: { by: [1361], items: [3068, 6664] },
  CleaveItems: { by: [2141], items: [3077, 6698, 3074, 3748] },
};
export function limitIndex(limits: ItemLimit[] = limitsData as ItemLimit[], taken: number[] = []): Map<number, number[]> {
  const byItem = new Map<number, number[]>();
  limits.forEach((g, k) => {
    const lift = LIFTED_BY[g.group];
    if (lift?.by.some((a) => taken.includes(a))) {
      // the lifted items may share it; any other member still clashes with every member: each lifted item gets its own
      // copy of the group's index, so two lifted items never meet, while the unlifted ones carry them all
      const own = new Set(lift.items.map(base));
      const ids = [...new Set(g.items.map(base))];
      const keys = [...own].filter((i) => ids.includes(i)).map((i, n) => k * 1000 + n + 1);
      [...own].filter((i) => ids.includes(i)).forEach((i, n) => byItem.set(i, [...(byItem.get(i) ?? []), keys[n]]));
      for (const id of ids) if (!own.has(id)) byItem.set(id, [...(byItem.get(id) ?? []), ...keys]);
      return;
    }
    // Boots are one slot anyway; components (Sheen, Tear) build into their group's finished items, so only finished
    // items clash in practice and the rule is applied to whatever the build lists.
    for (const id of g.items) byItem.set(base(id), [...(byItem.get(base(id)) ?? []), k]);
  });
  return byItem;
}

const DEFAULT = limitIndex();

/**
 * Tear items in their stacking form (TearItems group): the game blocks buying one only while another is still
 * stacking, so a finished build can hold two different ones (Nico 2026-11-27, his Ryze games: Archangel's turns into
 * Seraph's, then Winter's Approach; 4 of Ryze's 10 real six-item builds on 2026-11-29 hold both). The build engine
 * handles the order (a second one isn't Next while the first stacks); here they don't clash.
 */
const TEARS = new Set([3003, 3004, 3119, 2526]);

/** Whether two different items can't be owned together. */
export function clashes(a: number, b: number, index = DEFAULT): boolean {
  if (base(a) === base(b)) return false;
  if (TEARS.has(base(a)) && TEARS.has(base(b))) return false;
  const ga = index.get(base(a));
  if (!ga) return false;
  const gb = index.get(base(b)) ?? [];
  return ga.some((g) => gb.includes(g));
}

/** The first item of `owned` that `id` can't be owned with, if any. */
export function clashWith(id: number, owned: Iterable<number>, index = DEFAULT): number | undefined {
  for (const o of owned) if (clashes(id, o, index)) return o;
  return undefined;
}

/** The list with every item that clashes with `keep` or with an earlier item of the list left out. */
export function withoutClashes(ids: number[], keep: number[] = [], index = DEFAULT): number[] {
  const out: number[] = [];
  for (const i of ids) if (clashWith(i, [...keep, ...out], index) === undefined) out.push(i);
  return out;
}
