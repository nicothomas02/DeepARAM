import "server-only";
import championIds from "@/data/champion-ids.json";
import { pentakill, type PentakillRow } from "./pentakill";
import { readRepoJson } from "./repo-data";
import { destinyByChampion, type DestinyChampionRow } from "./weapon-of-destiny";

// The "Best upgrades" panel on a champion page: its best set of 4 augments (real estimated lifts plus simulated
// synergy, data/estimates/champion_upgrades.py), shown only while the Simulator counts in stats (lib/sim-policy.ts).
// The Headliner picks (Weapon of Destiny item, Pentakill Empowers) come from real games and show on every champion
// page: championHeadliners below, the same picks as the Tier List's Headliners tab.

type Data = {
  champions: Record<
    string,
    {
      weapon_of_destiny: { takedowns: number; options: { item: number; sim_gain: number }[] } | null;
      augments: { best: { augments: number[]; score: number; synergy: number; simulated?: boolean } } | null;
    }
  >;
};

export type ChampionUpgrades = {
  /** Best 4 augments, their estimated win rate boost together and the synergy part of it (fractions); simulated when
   * one of them has no real games yet (live or on this champion), so only the simulator put it in the set. */
  augments: { ids: number[]; boost: number; synergy: number; simulated: boolean } | null;
};

export function championUpgrades(alias: string): ChampionUpgrades | null {
  const key = (championIds as Record<string, number>)[alias];
  const c = readRepoJson<Data>("data/estimates/champion_upgrades.json")?.champions[String(key)];
  if (!c) return null;
  const best = c.augments?.best;
  const out: ChampionUpgrades = {
    augments:
      best?.augments.length === 4
        ? { ids: best.augments, boost: best.score / 100, synergy: best.synergy / 100, simulated: !!best.simulated }
        : null,
  };
  return out.augments ? out : null;
}

export type ChampionHeadliners = { destiny: DestinyChampionRow | null; pentakill: PentakillRow | null };

let destinyCache: Map<string, DestinyChampionRow> | null = null;

/** A champion's Headliner picks from real games: the item to make its Weapon of Destiny (with the items that take
 *  over against some enemy teams) and the abilities to Empower in Pentakill. Null when it has neither (Viego is
 *  never offered Weapon of Destiny). */
export function championHeadliners(alias: string): ChampionHeadliners | null {
  destinyCache ??= new Map(destinyByChampion().map((r) => [r.champion, r]));
  const out = { destiny: destinyCache.get(alias) ?? null, pentakill: pentakill().find((r) => r.champion === alias) ?? null };
  return out.destiny || out.pentakill ? out : null;
}
