import { describe, expect, it } from "vitest";
import { slotOptions, SLOT_THIN } from "@/lib/slot-options";
import type { ItemRow } from "@/lib/card-score";

const row = (id: number, deepScore: number): ItemRow => ({ items: [id], winRate: 0.5, pickRate: 0.1, lift: 0, deepScore, tier: "legendary" });
const classes: Record<number, string[]> = { 1: ["mage"], 2: ["mage"], 3: ["mage"], 4: ["marksman"], 5: ["mage"] };

describe("slotOptions (items by buying slot, Nico 2026-12-11)", () => {
  const rows = [row(1, 60), row(2, 80), row(3, 50), row(4, 90), row(5, 70)];
  // item -> buys at slot 1..2
  const counts = { "1": [40, 5], "2": [3, 30], "3": [20, 1], "4": [25, 0], "5": [1, 2] };

  it("ranks a slot by DeepScore and by buys, keeping the path's item and the path's style", () => {
    const [first, second] = slotOptions([1, 2], rows, counts, (id) => classes[id] ?? []);
    expect(first.slot).toBe(1);
    // 2 is the path's 2nd item, 4 a marksman item on a mage path, 5 has too few buys in slot 1
    expect(first.deep.map((o) => o.id)).toEqual([1, 3]);
    expect(slotOptions([1], rows, counts, (id) => classes[id] ?? [])[0].deep.map((o) => o.id)).toEqual([2, 1, 3]);
    expect(slotOptions([1], rows, counts, (id) => classes[id] ?? [])[0].popular.map((o) => o.id)).toEqual([1, 3, 2]);
    expect(first.deep.find((o) => o.inPath)?.id).toBe(1);
    expect(second.popular[0]).toMatchObject({ id: 2, inPath: true, buys: 30 });
    expect(second.deep.map((o) => o.id)).toEqual([2, 5]);
  });

  it("marks a slot with few buys as thin and keeps the path's item when the list is cut", () => {
    const [first] = slotOptions([3], rows, counts, (id) => classes[id] ?? [], 2);
    expect(first.buys).toBe(89);
    expect(first.thin).toBe(89 < SLOT_THIN);
    expect(first.deep).toHaveLength(2);
    expect(first.deep.some((o) => o.id === 3 && o.inPath)).toBe(true);
    const thin = slotOptions([1], rows, { "1": [10] }, () => []);
    expect(thin[0].thin).toBe(true);
  });

  it("has nothing to show without purchase-order data", () => {
    expect(slotOptions([1], rows, undefined, () => [])).toEqual([]);
  });
});
