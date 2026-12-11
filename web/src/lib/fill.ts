import "server-only";
import championIds from "@/data/champion-ids.json";
import { official } from "./dd-swap";
import { aramhexPatch } from "./aramhex-real";
import { livePatch } from "./highlights";
import { readRepoJson } from "./repo-data";
import type { Rated } from "./champion-page";

// Estimated summoner spells and game counts, the two things the main stats feed lacks
// (data/fill/README.md). Shown only while data/fill/config.json is switched on and the file is for the
// live patch. Estimated spell rows have a pick rate but no win rate.

type FillFile = {
  patch: string;
  estimated?: boolean;
  champions: Record<
    string,
    { games: number; spells: { ids: number[]; games: number; pick_rate: number; win_rate: number | null; pooled?: { win_rate: number; games: number; patches: number } }[] }
  >;
};
type ClientSpell = { id: number; name: string; iconPath: string; summonerLevel?: number };

export type SpellRow = Rated & {
  spells: { id: number; name: string; icon: string }[];
  games: number;
  /** Estimated pick rate only: winRate and lift are meaningless. */
  estimated: boolean;
  /** Both spells unlock before Mark (a new account's pair): it never leads (starterLast in lib/card-score.ts). */
  starter?: boolean;
};

const IDS = championIds as Record<string, number>;
const CLIENT = "public/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default";

let cached: FillFile | null | undefined;
function data(): FillFile | null {
  if (cached === undefined) {
    const on = readRepoJson<{ enabled?: boolean }>("data/fill/config.json")?.enabled === true;
    const file = on ? readRepoJson<FillFile>("data/fill/spells_games.json") : null;
    // Patch day (data/aramhex/merge.py carry_patch, Nico 2026-12-10): until AramHex publishes the new patch, its
    // latest patch's spell table stands, as the other carried tables do (16.24 day one showed no spells anywhere).
    cached = file && (file.patch === livePatch() || file.patch === aramhexPatch()) ? file : null;
  }
  return cached;
}

let spellInfo: Map<number, { name: string; icon: string; level: number }> | undefined;
/** A summoner spell's name and icon by id. */
export function spell(id: number) {
  if (!spellInfo) {
    spellInfo = new Map(
      (readRepoJson<ClientSpell[]>(`web/${CLIENT}/v1/summoner-spells.json`) ?? []).map((s) => [
        s.id,
        {
          name: s.name,
          // The account level the spell unlocks at (client data: Ghost and Heal 1, Barrier 4, Mark and Clarity 6, Flash 7).
          level: s.summonerLevel ?? 0,
          // The client path, lowercased under the mirrored game-data folder, then its official copy.
          icon: official(`/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default/${s.iconPath.replace("/lol-game-data/assets/", "").toLowerCase()}`),
        },
      ]),
    );
  }
  return spellInfo.get(id);
}

/**
 * A pair a new account takes because it has neither Flash nor Mark yet: both spells unlock below Mark's account level
 * (Ghost + Barrier, Ghost + Heal, Heal + Barrier; Mark unlocks at 6, Flash at 7). Spell study 2026-11-28
 * (research/deep-review/spells): 30-78% of these pairs' games are players with no skill bracket (AramHex 16.21-16.22,
 * vs 2-17% for every pair with Flash and 4-11% for Ghost + Mark), and in the top bracket Ghost + Barrier is 0.0002% of
 * games. Their win rates say who takes them (Ghost + Barrier +4 to +5 pts on almost every champion, Ghost + Heal -6 to
 * -9), not what the spells do, so they never lead a card.
 */
export function starterPair(ids: number[]): boolean {
  const mark = spell(32)?.level ?? 0;
  return mark > 0 && ids.every((id) => (spell(id)?.level ?? mark) < mark);
}

/** Whether the spells and game counts are estimates. */
export function fillEstimated(): boolean {
  return data()?.estimated === true;
}

/** Live-patch game count per champion alias, or null when the fill is off. */
export function fillGames(): Record<string, number> | null {
  const d = data();
  if (!d) return null;
  return Object.fromEntries(
    Object.entries(IDS).flatMap(([alias, id]) => (d.champions[id]?.games ? [[alias, d.champions[id].games]] : [])),
  );
}

/** A champion's live-patch spell pairs, most common first; empty when the fill is off. */
/** Flash's summoner spell id. A pair shows Flash first, the way players read it (Nico 2026-12-04: Zeri showed
 *  Cleanse then Flash); other pairs keep the data's order. */
const FLASH_ID = 4;
export const flashFirst = (ids: number[]) => (ids.includes(FLASH_ID) ? [FLASH_ID, ...ids.filter((id) => id !== FLASH_ID)] : ids);

export function fillSpells(alias: string, base: number): SpellRow[] {
  const c = data()?.champions[IDS[alias]];
  if (!c) return [];
  return c.spells.flatMap((s) => {
    const spells = flashFirst(s.ids).map((id) => (spell(id) ? { id, ...spell(id)! } : null));
    if (spells.some((x) => !x)) return [];
    const est = s.win_rate === null;
    return [
      {
        spells: spells as SpellRow["spells"],
        games: s.games,
        winRate: s.win_rate ?? base,
        pickRate: s.pick_rate,
        lift: est ? 0 : s.win_rate! - base,
        estimated: est,
        ...(starterPair(s.ids) ? { starter: true } : {}),
        ...(s.pooled ? { pooled: { winRate: s.pooled.win_rate, games: s.pooled.games, patches: s.pooled.patches } } : {}),
      },
    ];
  });
}
