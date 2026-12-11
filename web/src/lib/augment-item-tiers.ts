import "server-only";
import championIds from "@/data/champion-ids.json";
import { grade } from "./deepscore";
import { itemPages } from "./item-pages";
import { augmentHref } from "./augments";
import { readRepoJson } from "./repo-data";

// Augment items (Tier List ?tab=augment-items, augment pages' Synergies > Items): which items an augment makes better,
// Apex Inventor first (Nico 2026-11-30). From data/estimates/augment_items.py: for the champions who take the augment,
// the simulator compares their real build with and without each item, with and without the augment, and the shared
// calibration turns the results into expected win-rate points. An item's "boost" is what the augment adds to it.
// Simulated, so every surface says so. Only augments whose list passed the real-data check are shown (it reorders
// items, and holders' real builds support it and don't contradict it). The points stay off the page (augment win-rate policy, lib/augment-policy.ts):
// only the DeepScore made from them, and real build shares, are shown.

type Raw = {
  patch: string;
  augments: Record<
    string,
    {
      key: string;
      name: string;
      games: number;
      spread: number;
      champions: { champion: string; games: number }[];
      items: {
        id: number;
        key: string;
        boost: number;
        se: number;
        with: number;
        fits: number;
        champions: number;
        pair?: { rate: number; base: number; holders: number; payoff: Record<string, number> | null };
        archive?: { holders: number; built: number; base: number };
        /** Item Haste: valued only by the between-fights model (a lifeline, Zhonya's or Heartsteel back for more fights). */
        projected?: boolean;
      }[];
      by_champion: Record<string, { id: number; key: string; boost: number; with: number }[]>;
      /** The real-data check (augment_items.py check()): listed only when holders' real builds don't contradict it. */
      /** Item Haste augments: cooldowns it shortens that the simulator doesn't value yet (not ranked). */
      unranked?: { id: number; key: string; cooldown: number }[];
      check?: { agreement: number | null; items_checked: number; pair_places: number[]; listed: boolean };
    }
  >;
};

export type AugmentItemRow = {
  id: number;
  slug: string | null;
  name: string;
  icon: string;
  /** DeepScore 0-100 against this augment's other items (lib/deepscore.ts grade) and its tier. */
  score: number;
  tier: string;
  /** Its place in the list as a sort key (higher is better; the points it comes from stay off the page). */
  rank: number;
  /** Share of the augment's games (on the champions checked) whose champion it fits. */
  fits: number;
  /** Real games: share of holders who built it, and of the same champions' players without the augment. */
  built: number | null;
  base: number | null;
  /** A confirmed follow pattern (web/src/data/augment-items.json): holders build it far more than without. */
  confirmed: boolean;
  /** Ranked by the simulator's between-fights model only (Item Haste: back for more fights, real fight gaps). */
  projected: boolean;
};

export type AugmentItemList = {
  id: number;
  name: string;
  slug: string | null;
  /** Games with the augment on the champions checked (live patch). */
  games: number;
  /** How far apart its items' boosts are, in win-rate points: how much the augment reorders items. */
  spread: number;
  items: AugmentItemRow[];
  /** Items whose cooldown it shortens in ways the simulator doesn't value yet (Item Haste), listed unranked. */
  unranked: { id: number; slug: string | null; name: string; icon: string }[];
  /** Each checked champion's best items with the augment. */
  champions: { champion: string; share: number; items: { id: number; slug: string | null; name: string; icon: string }[] }[];
};

// Apex Inventor (item haste) first, as Nico asked; the rest by how much they reorder items.
const FIRST = 1002;
const MIN_ITEMS = 5;
const ALIASES = new Set(Object.keys(championIds));
const base10k = (i: number) => (i >= 100000 ? i % 10000 : i);

let cache: AugmentItemList[] | null = null;

export function augmentItemLists(): AugmentItemList[] {
  if (cache) return cache;
  const raw = readRepoJson<Raw>("data/estimates/augment_items.json");
  if (!raw) return (cache = []);
  const pages = new Map(itemPages().map((p) => [base10k(p.id), p]));
  const item = (id: number) => {
    const p = pages.get(base10k(id));
    return p ? { id: p.id, slug: p.slug ?? null, name: p.name, icon: p.icon ?? "" } : null;
  };
  const lists: AugmentItemList[] = [];
  for (const [aid, a] of Object.entries(raw.augments)) {
    const href = augmentHref(aid);
    if (!href) continue; // only augments in today's pool
    if (!a.check?.listed) continue; // only lists that passed the real-data check
    const rows = a.items.flatMap((x) => {
      const it = item(x.id);
      return it ? [{ ...x, it }] : [];
    });
    if (rows.length < MIN_ITEMS) continue;
    // The low end of each boost (one standard error of the fights' noise below), as DeepScore does for win rates.
    const lows = rows.map((r) => r.boost - r.se);
    const g = grade(lows);
    const order = lows.map((v, k) => [v, k] as const).sort((x, y) => x[0] - y[0]);
    const place = new Map(order.map(([, k], pos) => [k, pos + 1]));
    const total = a.champions.reduce((t, c) => t + c.games, 0) || 1;
    lists.push({
      id: Number(aid),
      name: a.name,
      slug: href.replace("/augments/", ""),
      games: a.games,
      spread: a.spread,
      items: rows.map((r, k) => {
        const holders = r.archive?.holders ?? r.pair?.holders ?? 0;
        return {
          ...r.it,
          score: g[k].deepScore,
          tier: g[k].tier,
          rank: place.get(k)!,
          fits: r.fits,
          built: r.pair ? r.pair.rate : r.archive && holders ? r.archive.built / holders : null,
          base: r.pair ? r.pair.base : r.archive ? r.archive.base : null,
          confirmed: !!r.pair,
          projected: !!r.projected,
        };
      }),
      unranked: (a.unranked ?? []).flatMap((x) => {
        const it = item(x.id);
        return it ? [it] : [];
      }),
      champions: a.champions
        .filter((c) => ALIASES.has(c.champion))
        .map((c) => ({
          champion: c.champion,
          share: c.games / total,
          items: (a.by_champion[c.champion] ?? []).slice(0, 3).flatMap((x) => {
            const it = item(x.id);
            return it ? [it] : [];
          }),
        }))
        .filter((c) => c.items.length),
    });
  }
  lists.sort((x, y) => Number(y.id === FIRST) - Number(x.id === FIRST) || y.spread - x.spread);
  return (cache = lists);
}

export function augmentItemList(id: number): AugmentItemList | null {
  return augmentItemLists().find((l) => l.id === id) ?? null;
}

export function augmentItemsPatch(): string | null {
  return readRepoJson<Raw>("data/estimates/augment_items.json")?.patch ?? null;
}
