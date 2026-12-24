// The champion page's crit picker (components/champion/CritPicker.tsx): bonus crit from augments and Stat Anvil shards
// re-plans the card's path with the apps' build engine (lib/engine/build-engine.ts plan()), from this champion's
// engine inputs (lib/champion-build.ts). Past 100% crit the engine weighs keeping each crit item against swapping it
// (critCap, critCapAhead, critOvercapWorth); this marks what changed against the card's path, the engine's plan with
// no bonus crit (tests/unit/crit-build.test.ts).
import { itemId, plan, type Named, type OverlayChamp } from "@/lib/engine/build-engine";
import type { ChampionBuildData } from "@/lib/champion-build";
import { ANVIL_CRIT, critOf } from "@/lib/crit-amounts";

/** One path item. was: the item it replaces; cap: it gave way past 100% crit; kept: a crit item kept past 100%. */
export type CritSlot = { id: number; name: string; icon: string | null; was?: { id: number; name: string }; cap?: boolean; kept?: boolean };

/** The champion as one of its build-style tabs (the card's tabs follow the champion's builds, best first). */
export function styleChamp(champ: OverlayChamp, tab: number | null): OverlayChamp {
  const b = tab !== null && (champ.builds?.length ?? 0) > 1 ? champ.builds?.[tab] : undefined;
  return b ? ({ ...champ, ...b, id: champ.id, builds: champ.builds, destiny: champ.destiny } as OverlayChamp) : champ;
}

const key = (it: Named) => itemId(it.icon);
const shown = (it: Named) => ({ id: (it as Named & { id?: number }).id ?? key(it), name: it.name, icon: it.icon ?? null });

/** The tab's path with this bonus crit, each item marked against the card's path (`card`: the items it shows, in
 *  order, which is the engine's path with no bonus crit); null with no bonus crit. */
export function critPath(d: ChampionBuildData, tab: number | null, card: { id: number; name: string }[], augments: number[], silver: number, gold: number): CritSlot[] | null {
  const crit = critOf(augments, silver, gold);
  if (crit <= 0) return null;
  const champ = styleChamp(d.champ, tab);
  const anvil = silver * ANVIL_CRIT.silver + gold * ANVIL_CRIT.gold;
  const next = plan({
    champ, kinds: d.kinds, picks: d.picks, fit: null, taken: augments, why: d.why, profiles: d.profiles,
    game: { champ: champ.id, items: [], stats: [crit], anvilCrit: anvil },
  });
  const cardIds = new Set(card.map((c) => c.id % 10000)), nextIds = new Set(next.path.map(key));
  const gone = card.filter((c) => !nextIds.has(c.id % 10000));
  const capped = next.rules.some((r) => r === "critCap" || r === "critCapAhead" || r === "critOvercapData" || r === "critCapPath");
  const isCrit = (id: number) => (d.kinds.items[String(id % 10000)] ?? []).includes("crit");
  let before = 0, n = 0;
  return next.path.map((it): CritSlot => {
    const s: CritSlot = shown(it);
    // past 100% when bought: the bonus crit plus 25% for each crit item ahead of it (the engine's critCapAhead count)
    const over = crit + 0.25 * before >= 0.995;
    if (isCrit(key(it))) before++;
    if (!cardIds.has(key(it))) {
      const was = gone[n++];
      if (was) {
        s.was = was;
        s.cap = capped && isCrit(was.id);
      }
    } else if (isCrit(key(it)) && over) s.kept = true;
    return s;
  });
}
