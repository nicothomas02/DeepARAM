import "server-only";
import championIds from "@/data/champion-ids.json";
import data from "@/data/item-purpose.json";
import { champName } from "./highlights";

// What an item is built for (/items/<slug>), per champion: where it ranks among that champion's most built items
// when each one is judged on what the champion's role builds items for, not on damage alone (Nico 2026-11-28: healing
// for Soraka, damage taken for Mundo). The simulator runs the champion's real build with and without each item; each
// role's weights on damage, damage taken, crowd control, heals and shields... are fitted on real per-champion item
// win rates and checked on the patch before (research/item-purpose/fit_purpose.py). Roles where that fit doesn't
// beat damage alone (assassins) are judged on damage. Each row shows the change in the (up to two) results its role leans on most.

export type Result =
  | "damage"
  | "alive"
  | "taken"
  | "mitigated"
  | "healing"
  | "shielding"
  | "heal_shield_out"
  | "cc";
type Entry = {
  rank: number;
  of: number;
  games: number;
  /** The simulated effect is an upper bound (Zhonya's: a perfect Stasis every fight), ranked as a best case. */
  best_case?: boolean;
  delta: Partial<Record<Result, number>>;
};
type Data = {
  patch: string;
  roles: Record<string, { shown: Result[] }>;
  champions: Record<string, { role: string; items: Record<string, Entry> }>;
};
const DATA = data as unknown as Data;
const ALIAS = new Map(
  Object.keys(championIds).map((a) => [a.toLowerCase(), a]),
);

export type PurposeRow = {
  id: string;
  name: string;
  rank: number;
  of: number;
  bestCase: boolean;
  shown: { key: Result; value: number }[];
};

/** The champions who hold this item most in real games, with its rank among their items by what they build for. */
export function itemPurpose(
  id: number,
  n = 5,
): { patch: string; champs: PurposeRow[] } | null {
  const rows = Object.entries(DATA.champions)
    .flatMap(([champ, c]) => {
      const e = c.items[String(id)];
      if (!e) return [];
      // A role with no result that tracks real games on its own is left out, since its rank would mislead
      // (supports were, until their items' heals and shields for allies were simulated: #864).
      const keys = DATA.roles[c.role]?.shown ?? [];
      if (!keys.length) return [];
      const alias = ALIAS.get(champ.toLowerCase()) ?? champ;
      const shown = keys
        .slice(0, 2)
        .filter((k) => typeof e.delta[k] === "number")
        .map((k) => ({ key: k, value: e.delta[k] as number }));
      return [
        {
          games: e.games,
          row: {
            id: alias,
            name: champName(alias),
            rank: e.rank,
            of: e.of,
            bestCase: !!e.best_case,
            shown,
          },
        },
      ];
    })
    .sort((a, b) => b.games - a.games)
    .slice(0, n)
    .map((r) => r.row);
  return rows.length ? { patch: DATA.patch, champs: rows } : null;
}
