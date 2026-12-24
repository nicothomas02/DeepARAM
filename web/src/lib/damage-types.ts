import "server-only";
import championIds from "@/data/champion-ids.json";
import { ddVersion } from "./dd-swap";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { item } from "./items";
import { readRepoJson } from "./repo-data";
import limits from "@/data/item-limits.json";
import substitutes from "@/data/item-substitutes.json";
import { LIFTED_BY } from "./item-limits";
import itemGroups from "@/data/item-groups.json";

// What kind of damage each champion deals and what each finished item gives, for the desktop app's enemy-aware
// damage line (apps/desktop companion.html): the enemy team's mix of physical and magic damage, from their champions
// and, as the game goes on, from the items they've bought. Item stats from Data Dragon; champion splits measured where
// there are enough games (below), else Data Dragon.

export type DamageTypes = {
  /** alias -> the share of the champion's damage that's magic, 0 to 1 (Data Dragon's attack and magic ratings) */
  champions: Record<string, number>;
  /** item id (last four digits, so Mayhem's copies match) -> what it gives: "ad", "ap", "armor", "mr", "crit", "as",
   *  "haste", "armorpen", "magicpen", "mana", "ult" (works through the ultimate), "ranged" (ranged attacks only), "onhit" (applies or adds on-hit effects) */
  items: Record<string, string[]>;
  /** boots ids (last four digits), to tell whether the player has bought boots yet */
  boots: number[];
  /** item id (last four digits) -> [name, total cost, the components it's built from (ids)], for "buy now" */
  recipes: Record<string, [string, number, number[]]>;
  /** What the shop pays back for an item, where that isn't 70% of its cost (Doran's items, Dark Seal, Guardian Angel,
   *  Seeker's Armguard: 40%; Rite of Ruin 50%): item id (last four digits) -> gold. */
  sells?: Record<string, number>;
  /** Items the shop never sells but you can end up holding (a free upgrade such as Diadem of Songs, Ornn's
   *  Masterworks): item id (last four digits) -> [name, value in gold], so the after-game build lists them too. */
  upgrades?: Record<string, [string, number]>;
  /** The game's "own only one" groups (item ids, last four digits) the build engine enforces (lib/item-limits.ts). */
  limits: number[][];
  /** Groups the shop enforces unless you took an augment that lifts them for `lift` (Icathia's Fall: Sunfire Aegis and
   *  Hollow Radiance; Ultra Hydra: Tiamat and three Hydras, not Stridebreaker). */
  liftedLimits: { items: number[]; by: number[]; lift: number[] }[];
  /** Role substitutes, rarely built together: a swap replaces its substitute (data/item-substitutes.json). */
  substitutes: number[][];
  /** Champions that don't use mana (Data Dragon partype other than "Mana": Energy, Fury, Blood Well, none...). */
  manaless: string[];
  /** Melee champions (Data Dragon base attack range 325 or less; form-swappers like Jayce and Gnar count by base form). */
  melee: string[];
  /** alias -> the champion's average share of its team's damage to champions, 0 to 1 (101.qq.com Mayhem stats,
   *  data/cn/champions.json avg_damage_ratio): the engine pledges Knight's Vow to the ally who deals the most. */
  dealt: Record<string, number>;
  /** Item id (last four digits) -> the site's own icon for it (2026-12-05 screen pass: the app guessed art paths from
   *  ids, so an empty dead-shop box, "Buy" with no item and a missing Dawncore in a game review; Atma's Reckoning,
   *  Radiant Virtue, Overlord's Bloodmail and others have no art at any id path the app tried). */
  icons?: Record<string, string>;
  /** Item id (last four digits) -> [lethality, flat magic penetration] its own stats give (shop stat lines; % lines
   *  don't count), so the engine can tell the flat pen your augments add from your items' (penSecond: Tooth Fairy). */
  flatPen?: Record<string, [number, number]>;
};

type DdChampion = { partype?: string; info: { attack: number; magic: number }; stats?: { attackrange?: number } };
type DdItem = {
  name?: string;
  tags?: string[];
  gold?: { total: number; purchasable?: boolean };
  into?: string[];
  from?: string[];
  maps?: Record<string, boolean>;
  description?: string;
  plaintext?: string;
};

/** Games a champion needs in the measured split before it replaces Data Dragon's ratings. */
export const MEASURED_GAMES = 30;

const KIND: [string, string[]][] = [
  ["ad", ["Damage", "CriticalStrike", "AttackSpeed", "ArmorPenetration"]],
  ["ap", ["SpellDamage", "MagicPenetration"]],
  ["armor", ["Armor"]],
  ["mr", ["SpellBlock"]],
  ["crit", ["CriticalStrike"]],
  ["as", ["AttackSpeed"]],
  ["haste", ["AbilityHaste", "CooldownReduction"]],
  ["armorpen", ["ArmorPenetration"]],
  ["magicpen", ["MagicPenetration"]],
  ["mana", ["Mana"]],
];

/** The holder's own stats (the shop's stat lines) -> kind. A shop category can come from a passive that helps allies
 *  instead (below), and some own stats have no category (Atma's Reckoning's haste, Ultra Hydra's lethality). */
const STAT_KIND: Record<string, string> = {
  "Attack Damage": "ad", "Ability Power": "ap", Armor: "armor", "Magic Resist": "mr", "Critical Strike Chance": "crit",
  "Attack Speed": "as", "Ability Haste": "haste", Lethality: "armorpen", "Armor Penetration": "armorpen",
  "Magic Penetration": "magicpen", Mana: "mana",
};
const ownStats = (description = "") =>
  (description.match(/<stats>(.*?)<\/stats>/)?.[1] ?? "")
    .split(/<br\s*\/?>/)
    // each line is "<attention>40</attention> Attack Damage": the stat's name follows the last tag
    .map((l) => STAT_KIND[l.slice(l.lastIndexOf(">") + 1).replace(/^[\d.,%+\s]+/, "").trim()])
    .filter(Boolean);

/** Item ids ARAM Mayhem's shop lists (web/scripts/fetch_item_groups.py, the mode's own item lists). */
const MAYHEM_SHOP = new Set(
  Object.entries(itemGroups as Record<string, { m?: number }>).filter(([, v]) => v.m).map(([id]) => id),
);

export function damageTypes(): DamageTypes {
  const dir = `web/public/assets/dd/${ddVersion}/data/en_US`;
  const champs =
    readRepoJson<{ data: Record<string, DdChampion> }>(`${dir}/champion.json`)
      ?.data ?? {};
  const items =
    readRepoJson<{ data: Record<string, DdItem> }>(`${dir}/item.json`)?.data ??
    {};
  const byLower = new Map(
    Object.entries(champs).map(([k, v]) => [k.toLowerCase(), v]),
  );
  const out: DamageTypes = {
    champions: {},
    items: {},
    boots: [],
    recipes: {},
    sells: {},
    upgrades: {},
    limits: (limits as { group: string; items: number[] }[])
      .filter((g) => !LIFTED_BY[g.group])
      .map((g) => [...new Set(g.items.map((i) => (i >= 100000 ? i % 10000 : i)))]),
    // groups an augment lifts, separate so an older engine bundle (which knows no lift) keeps reading `limits` as before
    liftedLimits: (limits as { group: string; items: number[] }[])
      .filter((g) => LIFTED_BY[g.group])
      .map((g) => ({ items: [...new Set(g.items.map((i) => (i >= 100000 ? i % 10000 : i)))], by: LIFTED_BY[g.group].by, lift: LIFTED_BY[g.group].items })),
    substitutes: substitutes.pairs,
    manaless: [],
    melee: [],
    dealt: {},
    flatPen: {},
  };
  const cn = readRepoJson<{ champions: { champion_id: number; avg_damage_ratio?: number }[] }>("data/cn/champions.json")?.champions ?? [];
  const dealtById = new Map(cn.filter((c) => typeof c.avg_damage_ratio === "number").map((c) => [c.champion_id, c.avg_damage_ratio as number]));
  // The measured split (data/estimates/damage_types.json: physical and magic damage to champions in archived Mayhem
  // games, all ten players, the site's own "Damage type" numbers) where a champion has MEASURED_GAMES games; else Data
  // Dragon's 1-10 attack and magic ratings. Those ratings misread 20 of 163 measured champions: Qiyana rated all
  // magic (measured 12% magic), Seraphine, Vex and Twisted Fate an even split (87-96% magic), Gwen mostly physical
  // (85% magic). The engine reads this for the champion's own damage type (breakpoints, elixirs, converters).
  const measured =
    readRepoJson<{ champions: Record<string, { physical: number; magic: number; games: number }> }>(
      "data/estimates/damage_types.json",
    )?.champions ?? {};
  for (const [alias, cid] of Object.entries(championIds as Record<string, number>)) {
    const dd = byLower.get(alias.toLowerCase());
    if (dd?.partype !== undefined && dd.partype !== "Mana") out.manaless.push(alias);
    if (dd?.stats?.attackrange !== undefined && dd.stats.attackrange <= 325) out.melee.push(alias);
    const share = dealtById.get(cid);
    if (share !== undefined) out.dealt[alias] = Math.round(share * 1000) / 1000;
    const m = measured[String(cid)];
    if (m && m.games >= MEASURED_GAMES && m.physical + m.magic > 0) {
      out.champions[alias] = Math.round((m.magic / (m.physical + m.magic)) * 100) / 100;
      continue;
    }
    const c = byLower.get(alias.toLowerCase());
    if (!c) continue;
    const { attack, magic } = c.info;
    out.champions[alias] =
      attack + magic ? Math.round((magic / (attack + magic)) * 100) / 100 : 0.5;
  }
  const short = (id: string | number) => Number(id) % 10000;
  // Ids share their last four digits across modes, and not always with the same item: Arena's 77xxxx copies reuse
  // them (773084 is Innervating Locket, not Heartsteel; 773109 Madred's Bloodrazor, not Knight's Vow). The base id
  // (else the lowest copy) names the item, and a copy with another name never fills its entry (2026-11-28 replay of
  // every archived game: 36 items carried another item's stats, so owning Heartsteel read as AD and re-planned Akali's
  // build to Enchanter).
  // The copy Mayhem's shop sells comes first (126697 Hubris and 123430 Rite of Ruin, whose base ids aren't on the ARAM
  // map: 3430 has other stats), and names compare without case: Rite of Ruin's base copy is "Rite Of Ruin", so the
  // Mayhem copy was skipped and the engine had no recipe for it (1 million games in 16.23; 71% of Yasuo players
  // finish it): never counted as a finished item, a full slot, or a swap.
  const named = new Map<number, string>();
  const order = Object.entries(items).sort(
    (a, b) => Number(MAYHEM_SHOP.has(b[0])) - Number(MAYHEM_SHOP.has(a[0])) || Number(a[0]) - Number(b[0]),
  );
  for (const [id, it] of order) {
    const name = (it.name ?? "").toLowerCase();
    if (!named.has(short(id))) named.set(short(id), name);
    else if (named.get(short(id)) !== name) continue;
    // Every item the ARAM shop sells, with what it's built from, so the app can say what your gold buys now.
    if (
      it.maps?.["12"] &&
      it.gold?.purchasable &&
      it.gold.total > 0 &&
      !out.recipes[short(id)]
    ) {
      out.recipes[short(id)] = [
        it.name ?? "",
        it.gold.total,
        (it.from ?? []).map(short),
      ];
      // the shop's sell price, only where it isn't the usual 70% (the engine assumes 70% elsewhere)
      const sell = (it.gold as { sell?: number }).sell;
      if (typeof sell === "number" && Math.abs(sell - Math.round(it.gold.total * 0.7)) > 2) out.sells![short(id)] = sell;
    } else if (it.maps?.["12"] && it.gold && !it.gold.purchasable && it.gold.total >= 1000 && !out.upgrades![short(id)])
      out.upgrades![short(id)] = [it.name ?? "", it.gold.total];
    // flat pen from its own stat lines, components too (Serrated Dirk), the Mayhem copy first
    // (read in place: markup around the number and the stat name is skipped, never stripped, so nothing here is HTML)
    const statLines = (it.description?.match(/<stats>(.*?)<\/stats>/)?.[1] ?? "").split(/<br\s*\/?>/);
    const gap = "(?:\\s|<[^>]*>)*";
    const flat = (name: string) => Number(statLines.map((l) => new RegExp(`^${gap}([\\d.]+)${gap}${name}${gap}$`).exec(l)?.[1]).find((v) => v !== undefined) ?? 0);
    const pen: [number, number] = [flat("Lethality"), flat("Magic Penetration")];
    if ((pen[0] || pen[1]) && !out.flatPen![String(short(id))]) out.flatPen![String(short(id))] = pen;
    // Finished items and boots only: components say little about what a champion is building.
    const boots = it.tags?.includes("Boots") ?? false;
    if (boots && !out.boots.includes(Number(id) % 10000))
      out.boots.push(Number(id) % 10000);
    if (!boots && ((it.gold?.total ?? 0) < 2000 || it.into?.length)) continue;
    // The shop's AttackSpeed category also marks attack speed a passive gives allies (Ardent Censer's Sanctify,
    // Bandlepipes' Fanfare): it counts (and implies AD) only when the item's own stats give attack speed. Their buyers
    // (AramHex 16.22 + 16.23): Ardent Censer 88% magic damage, enchanters; Bandlepipes tanks and supports, so neither
    // is an AD item (both read AD, Bandlepipes as AD only).
    const own = ownStats(it.description);
    const tags = (it.tags ?? []).filter((t) => t !== "AttackSpeed" || own.includes("as"));
    const kinds = KIND.filter(([k, cats]) => cats.some((t) => tags.includes(t)) || own.includes(k)).map(([k]) => k);
    // "ult": the item's passive or haste works through the ultimate (shop text names it: Axiom Arc, Malignance,
    // Experimental Hexplate, Zeke's, Fiendhunter Bolts), so Back To Basics, which seals the ultimate, empties it.
    if (/Ultimate/.test(it.description ?? "")) kinds.push("ult");
    // "ranged": the item's headline effect only works on ranged attacks (shop summary starts "Ranged attacks":
    // Runaan's Hurricane's bolts), so Draw Your Sword, which makes you melee, empties it.
    if (/^Ranged attacks\b/.test(it.plaintext ?? "")) kinds.push("ranged");
    // "onhit": the item applies or adds on-hit effects (shop text "on-hit": Blade of the Ruined King, Guinsoo's, Wit's End,
    // and Runaan's Hurricane, whose bolts apply on-hit), so a crit item that is also an on-hit item fits an on-hit
    // champion (Nico 2026-11-29: "Runaan, despite having crit, is a great on-hit applier so don't limit it to either one")
    if (/on-hit/i.test(it.description ?? "")) kinds.push("onhit");
    if (kinds.length && !out.items[String(short(id))]) out.items[String(short(id))] = kinds;
  }
  // Every shop item's exact icon, so the apps load it in one request instead of trying ids in turn (a tile stayed
  // blank while the tries ran, or for good when none of the ids had art).
  const icons: Record<string, string> = {};
  for (const short of Object.keys(out.recipes)) {
    const b = Number(short);
    const icon = [220000 + b, b, 320000 + b, 770000 + b].map((i) => item(i)?.icon).find((u) => u && existsSync(join(process.cwd(), "public", u.replace(/^\//, ""))));
    if (icon) icons[short] = icon;
  }
  out.icons = icons;
  return out;
}
