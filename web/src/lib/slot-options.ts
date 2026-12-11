import type { ItemRow, SlotCounts } from "@/lib/card-score";

// Item options by buying slot (Nico 2026-12-11: "display items by order picked ... view first item options by
// popularity and recommended"). For each legendary slot of a build path (1st to 6th, boots not counted), the items the
// champion's players buy in that slot (data/estimates/item_slots.json: purchase order from game timelines; the stats
// feeds only list builds as sets), two ways: Recommended, best DeepScore first (the champion's own single-item
// DeepScore), and Most popular, most bought in that slot first. The path's other items aren't options; options keep
// to the path's style (a shared shop class), so a crit tab isn't offered mage items. The path's own item for the slot
// is always listed.

export type SlotOption = { id: number; buys: number; inPath: boolean };
export type SlotView = {
  slot: number;
  /** How many first buys of a legendary the timelines hold for this slot on this champion. */
  buys: number;
  /** Too few buys to trust the order: the options show, marked estimated. */
  thin: boolean;
  deep: SlotOption[];
  popular: SlotOption[];
};

/** Below this many buys in a slot, its options are marked estimated. */
export const SLOT_THIN = 30;
/** An item needs this many of the champion's buys in the slot to be an option there. */
export const SLOT_MIN_BUYS = 2;
/** Options listed per slot and order. */
export const SLOT_PER = 4;

const base = (id: number) => (id >= 100000 ? id % 10000 : id);

export function slotOptions(
  /** The path's legendary items in buying order (no boots). */
  path: number[],
  /** The champion's single-item rows (DeepScore, legendary tier). */
  rows: ItemRow[],
  counts: SlotCounts | undefined,
  classesOf: (id: number) => string[],
  per = SLOT_PER,
): SlotView[] {
  if (!counts || !path.length) return [];
  const byBase = new Map<number, ItemRow>();
  for (const r of rows) if (r.items.length === 1 && (r.tier === undefined || r.tier === "legendary") && !byBase.has(base(r.items[0]))) byBase.set(base(r.items[0]), r);
  const style = new Set(path.flatMap((i) => classesOf(base(i))));
  const fits = (id: number) => {
    const c = classesOf(id);
    return !style.size || !c.length || c.some((x) => style.has(x));
  };
  const ds = (id: number) => byBase.get(id)?.deepScore ?? -Infinity;
  const inPath = new Set(path.map(base));
  return path.slice(0, 6).map((own, k) => {
    const at = (id: number) => counts[String(id)]?.[k] ?? 0;
    const total = Object.values(counts).reduce((t, c) => t + (c[k] ?? 0), 0);
    const ownId = base(own);
    // the path's other items are already bought in their own slots
    const cands = [...byBase.keys()].filter((id) => !inPath.has(id) && at(id) >= SLOT_MIN_BUYS && fits(id));
    const opt = (id: number): SlotOption => ({ id: byBase.get(id)?.items[0] ?? id, buys: at(id), inPath: id === ownId });
    const pick = (order: (a: number, b: number) => number) => [ownId, ...cands].sort(order).slice(0, per).map(opt);
    const deep = pick((a, b) => ds(b) - ds(a) || at(b) - at(a));
    const popular = pick((a, b) => at(b) - at(a) || ds(b) - ds(a));
    // the path's own item stays listed even when it isn't among the first `per`
    const withOwn = (l: SlotOption[]) => (l.some((o) => o.inPath) ? l : [...l.slice(0, per - 1), { id: own, buys: at(ownId), inPath: true }]);
    return { slot: k + 1, buys: total, thin: total < SLOT_THIN, deep: withOwn(deep), popular: withOwn(popular) };
  });
}
