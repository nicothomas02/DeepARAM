import { buildOrder, type ItemRow } from "./card-score";
import { cardBuyOrder, firstBuyOrder } from "./engine/first-buys";

// A build tab's path as the champion card draws it, and the "Items 4 to 6" slot each legendary of it fills, so the two
// always agree (Nico 2026-12-05: AP Zeri's DeepBuild showed Void Staff as its 6th item while the path had it 5th).

/** The first-buy item (Hubris, Heartsteel...) when one of the full build's picks is one: it leads the path. */
export function leadOf(core: ItemRow): number | undefined {
  const all = firstBuyOrder([...buildOrder(core), ...(core.full ?? []).map((r) => r.items[0])]);
  return (core.full ?? []).some((r) => r.items[0] === all[0]) ? all[0] : undefined;
}

/** The path as the card draws it: the first-buy lead, the core in buying order (boots in their place), then the full
 *  build's later picks. `full`: one of the full build's picks rather than a core item. */
export function pathOf(core: ItemRow): { id: number; full: boolean }[] {
  const lead = leadOf(core);
  return [
    ...(lead !== undefined ? [{ id: lead, full: true }] : []),
    ...cardBuyOrder(buildOrder(core), (i) => i === core.boots).map((id) => ({ id, full: false })),
    ...(core.full ?? []).filter((r) => r.items[0] !== lead).map((r) => ({ id: r.items[0], full: true })),
  ];
}

const noStats = (id: number): ItemRow => ({ items: [id], winRate: NaN, pickRate: NaN, lift: NaN });

/**
 * A path of item ids (styleTabSim: the core, then the full build's picks not in it) laid onto a tab's core row. A
 * swapped-in pick carries its own numbers from the tab's slot rows (the slot the item it replaces was bought in first),
 * never those of the item it replaces; an item the path now holds in its core no longer shows as a slot option.
 */
export function swapPath(row: ItemRow, ids: number[]): ItemRow {
  let k = row.items.length;
  const core = ids.slice(0, row.items.length);
  const notCore = (r: { items: number[] }) => !core.includes(r.items[0]);
  const slots = row.slots ?? [];
  const rowOf = (id: number, was: ItemRow): ItemRow => {
    if (id === was.items[0]) return was;
    const home = slots.find((s) => s.items.some((r) => r.items[0] === was.items[0]));
    const all = [...(home?.items ?? []), ...slots.flatMap((s) => s.items), ...(row.later ?? [])];
    return all.find((r) => r.items[0] === id) ?? noStats(id);
  };
  return {
    ...row,
    items: core,
    later: row.later?.filter(notCore),
    slots: row.slots?.map((x) => ({ ...x, items: x.items.filter(notCore) })),
    full: (row.full ?? []).map((r) => (row.items.includes(r.items[0]) ? r : rowOf(ids[k++] ?? r.items[0], r))),
  };
}

/**
 * The path's item for each of the 4th to 6th item slots, counted as the path reads: legendaries only (boots don't take
 * a slot), the first-buy lead first. A full-build pick brings its own row; a core item that reaches the 4th slot (after
 * a lead) takes its numbers from that slot's rows.
 */
export function slotPicks(core: ItemRow): Record<number, ItemRow> {
  const out: Record<number, ItemRow> = {};
  let n = 0;
  for (const x of pathOf(core)) {
    if (x.id === core.boots) continue;
    n++;
    if (n < 4 || n > 6) continue;
    const own = x.full ? (core.full ?? []).find((r) => r.items[0] === x.id) : undefined;
    const slot = core.slots?.find((s) => s.slot === n)?.items.find((r) => r.items[0] === x.id);
    out[n] = own ?? slot ?? (core.later ?? []).find((r) => r.items[0] === x.id) ?? noStats(x.id);
  }
  return out;
}
