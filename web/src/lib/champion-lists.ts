import { championPage, tieredAnyAugments, type ItemRow } from "./champion-page";
import { readRepoJson } from "./repo-data";
import { champList } from "./champions";
import { ITEM_TIERS, type ItemTier } from "./items";
import { ITEM_CHANGERS } from "./augment-swaps";
import { patchName } from "./patch-name";
import augmentNames from "@/data/augment-names.json";
import championIds from "@/data/champion-ids.json";
import { buildLabel } from "./build-labels";
import type { Situation } from "./situations";

// The champion page's two longest lists, loaded only when a visitor opens them (Nico's "trim the worst", 2026-11-25):
// the teammates past the first MATES_FIRST rows and the whole "All items" fold. Together they were about half the
// page's elements. The page renders the first rows itself; /data/champion-lists/<Alias> serves the rest, built once
// per deploy (app/data/champion-lists/[alias]/route.ts).

const AUG_NAMES = augmentNames as Record<string, string>;
const CHAMP_IDS = championIds as Record<string, number>;

/** Teammate rows the page renders itself; the rest load on "Show all". */
export const MATES_FIRST = 8;

export type LazyMate = { id: string; name: string; synergy: number; pickRate: number; noCC: boolean; games: number | null };
export type LazyTile = {
  id: number;
  deepScore?: number;
  deepEdge?: number;
  lift: number;
  winRate: number;
  games?: number;
  pickRate: number;
  /** Few players build it though it scores above the card's best full-build pick; the augment that explains it. */
  few?: { augment?: string; build?: string };
  /** Why it is worth noting (Nico 2026-12-11, in place of the card's Situational items): the augments that make it
   *  matter, with the reason, and the enemy lineups it answers. Shown as small icons on the tile. */
  notes?: ItemNote[];
  /** The "Any augments" view: every player's numbers and the DeepScore with augment-driven players in. The tile's own
   *  numbers are the "No augments" view (the default): augment-driven players left out (augment_free.json). */
  any?: { deepScore?: number; deepEdge?: number; lift: number; winRate: number; pickRate: number };
};
/** driver: an augment that leads players to the item (shown in the Any augments view only). */
export type ItemNote = { augment: number; name: string; why: string; v?: Record<string, string | number>; driver?: boolean } | { situation: Situation };

/** In the Any augments view, an item whose buyers took an augment that leads to it at least this often (the No augments
 *  view's correction, augment_free.json) shows those augments' icons. About a quarter of built items reach it. */
export const DRIVEN_SHARE = 0.15;
/** The augments shown for a driven item: holders buy it at least this many times as often as expected
 *  (augment_drivers.json, pooled over champions), or the champion's own test found it (augment_drivers.json
 *  "champions"), the strongest three. */
const DRIVER_RATIO = 1.5;
/** Pseudo-buys on both sides of the ratio, as augment_free.py shrinks it, so a handful of buys can't make a driver. */
const SHRINK = 5;
type AugmentDrivers = {
  augments: Record<string, { hold?: Record<string, number[]> }>;
  /** champion id -> decision -> item -> augment -> [..., rise, share of holders that early] (every augment tested). */
  champions?: Record<string, { hold?: Record<string, Record<string, number[]>> }>;
};
export type LazyOlder = { id: number; winRate: number; games?: number; pickRate: number };
export type LazyTier = { tier: ItemTier; rows: LazyTile[]; older: LazyOlder[] };
export type ChampionLists = {
  mates: LazyMate[];
  items: LazyTier[];
  earlierPatch: string;
  info: Record<number, { name: string; icon?: string }>;
};

const tierOf = (r: ItemRow) => r.tier ?? "legendary";

export function championLists(alias: string): ChampionLists | null {
  const p = championPage(alias);
  if (!p) return null;
  const names = new Map(champList().map((c) => [c.id, c.name]));
  const mates = p.mates.slice(MATES_FIRST).map((m) => ({ ...m, name: names.get(m.id) ?? m.id }));

  // Legendaries that score above the card's best full-build pick but that few players build (under a quarter of the
  // most built one): say why they aren't in the build (Nico 2026-11-23). The bar was the weakest full-build pick until
  // 2026-11-25: backtested 16.22 -> 16.23, items over the weakest held up 55% of the time, over the best 88%
  // (research/few-players-items), so Nico chose the best.
  const legend = p.items.filter((r) => tierOf(r) === "legendary");
  const topPick = Math.max(0, ...legend.map((r) => r.pickRate));
  const fullScores = (p.core[0]?.full ?? []).map((r) => r.deepScore ?? 0);
  const fullBar = fullScores.length ? Math.max(...fullScores) : Infinity;
  // What else on the page explains a tagged item (2026-11-25, case by case): another build tab it belongs to, or the
  // card's situational list. An augment that explains it comes first, then the build, then the situation.
  const buildOf = new Map<number, string>();
  for (const b of p.builds)
    if (!b.main) for (const i of [...b.core.items, ...(b.core.full ?? []).map((r) => r.items[0])]) if (!buildOf.has(i)) buildOf.set(i, buildLabel(b.style, b.niche));
  // The notes on each tile: every build tab's augment swaps (an augment that makes the item matter) and each tab's top
  // pick per situation (vs healing, vs tanks...), each once. They were the card's Situational items (Nico 2026-12-11:
  // "remove situational items, maybe incorporate augment icon hover on All items for ones to note").
  const plans = [p, ...(p.recommended ? [p.recommended] : []), ...p.builds];
  const notes = new Map<number, ItemNote[]>();
  const note = (item: number, n: ItemNote, same: (x: ItemNote) => boolean) => {
    const id = item % 10000;
    const list = notes.get(id) ?? [];
    if (!list.some(same)) notes.set(id, [...list, n]);
  };
  for (const b of plans)
    for (const sw of b.augmentSwaps) note(sw.item, { augment: sw.augments[0], name: AUG_NAMES[sw.augments[0]] ?? "", why: sw.why }, (x) => "augment" in x && x.augment === sw.augments[0]);
  // Items the augment-skew split finds augment-driven (augment_free.json, the split the DeepScores and the No augments
  // view use): the augments that lead the champion's players to them, shown in the Any augments view. Read when the
  // lists are built, so new driver data shows without code changes.
  const raw = readRepoJson<AugmentDrivers>("data/estimates/augment_drivers.json");
  const drivers = raw?.augments ?? {};
  const own = raw?.champions?.[String(CHAMP_IDS[alias] ?? "")]?.hold ?? {};
  const pool = new Set(p.augments.map((a) => String(a.id)));
  for (const r of p.items) {
    const a = r.augmentFree;
    if (!a || a.share < DRIVEN_SHARE) continue;
    const id = String(r.items[0] % 10000);
    const found = new Map<number, number>();
    // The champion's own test first (it found the augment on this champion), then pooled skews in its pool.
    for (const [aug, v] of Object.entries(own[id] ?? {})) found.set(Number(aug), 1000 + (v[4] ?? 0));
    for (const [aug, d] of Object.entries(drivers)) {
      const h = d.hold?.[id];
      if (!pool.has(aug) || !h || (h[1] + SHRINK) / (h[2] + SHRINK) < DRIVER_RATIO) continue;
      if (!found.has(Number(aug))) found.set(Number(aug), h[1] - h[2]);
    }
    const top = [...found].filter(([aug]) => AUG_NAMES[aug]).sort((x, y) => y[1] - x[1]).slice(0, 3);
    for (const [aug] of top)
      note(
        r.items[0],
        { augment: aug, name: AUG_NAMES[aug], why: "Leads players to this item: {pct} of its buyers took an augment that does. No augments leaves them out.", v: { pct: `${Math.round(a.share * 100)}%` }, driver: true },
        (x) => "augment" in x && x.augment === aug,
      );
  }
  for (const b of plans)
    for (const st of b.situational) if (st.options[0]) note(st.options[0].items[0], { situation: st.situation }, (x) => "situation" in x && x.situation === st.situation);
  // The "Any augments" view's DeepScores (every player in), by item.
  const anyScore = new Map(tieredAnyAugments(p.items).map((r) => [r.items[0], r]));
  const items: LazyTier[] = [];
  const used = new Set<number>();
  for (const tier of ITEM_TIERS) {
    const list = p.items.filter((r) => tierOf(r) === tier);
    const older = p.earlierItems.filter((r) => tierOf(r) === tier);
    if (!list.length && !older.length) continue;
    items.push({
      tier,
      rows: list.map((r) => {
        const id = r.items[0];
        used.add(id);
        const few = tier === "legendary" && r.pickRate < 0.25 * topPick && (r.deepScore ?? 0) > fullBar;
        const c = few ? ITEM_CHANGERS.find((x) => x.item === id && p.augments.some((a) => x.ids.includes(a.id))) : undefined;
        const aug = c && p.augments.find((a) => c.ids.includes(a.id))?.id;
        // No augments (the default): the augment-driven players' games and the win rate they carried left out, as the
        // DeepScore already does (card-score.ts scoreRows).
        const af = r.augmentFree?.share ? r.augmentFree : undefined;
        const any = anyScore.get(id);
        return {
          id,
          deepScore: r.deepScore,
          deepEdge: r.deepEdge,
          lift: af ? r.lift - af.points / 100 : r.lift,
          winRate: af ? r.winRate - af.points / 100 : r.winRate,
          games: af && r.games ? r.games * (1 - af.share) : r.games,
          pickRate: af ? r.pickRate * (1 - af.share) : r.pickRate,
          ...(af || (any && any.deepScore !== r.deepScore) ? { any: { deepScore: any?.deepScore, deepEdge: any?.deepEdge, lift: r.lift, winRate: r.winRate, pickRate: r.pickRate } } : {}),
          few: few
            ? aug
              ? { augment: AUG_NAMES[aug] }
              : buildOf.has(id)
                ? { build: buildOf.get(id) }
                : {}
            : undefined,
          ...(notes.has(id % 10000) ? { notes: notes.get(id % 10000) } : {}),
        };
      }),
      older: older.map((r) => {
        used.add(r.items[0]);
        return { id: r.items[0], winRate: r.winRate, games: r.games, pickRate: r.pickRate };
      }),
    });
  }
  const info = Object.fromEntries([...used].filter((id) => p.itemInfo[id]).map((id) => [id, p.itemInfo[id]]));
  return { mates, items, earlierPatch: p.earlierPatch ? patchName(p.earlierPatch) : "", info };
}
