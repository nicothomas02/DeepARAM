// Past 100% crit, the order to sell crit items in (lib/crit-sell.ts, research/crit-overcap/crit_sell_order.py).
import { describe, expect, it } from "vitest";
import { critSellOrder, critSellRanks } from "@/lib/crit-sell";
import { overlayChampion } from "@/lib/overlay-champion";
import type { QuickBuild } from "@/lib/quick-build";
import { damageTypes } from "@/lib/damage-types";
import data from "@/data/crit-sell-order.json";

const champs = (data as { champions: Record<string, number[]> }).champions;
const crit = new Set(Object.entries(damageTypes().items).filter(([, t]) => t.includes("crit")).map(([id]) => Number(id)));

describe("crit sell order", () => {
  it("ranks two or more crit items, each once, for the crit champions", () => {
    expect(Object.keys(champs).length).toBeGreaterThanOrEqual(30);
    for (const [c, order] of Object.entries(champs)) {
      expect(order.length, c).toBeGreaterThanOrEqual(2);
      expect(new Set(order).size, c).toBe(order.length);
      for (const id of order) expect(crit.has(id), `${c} ${id}`).toBe(true);
    }
  });
  it("leaves out champions whose kit turns extra crit into AD", () => {
    expect(critSellOrder("Yasuo")).toEqual([]);
    expect(critSellOrder("Yone")).toEqual([]);
  });
  it("numbers only the ranked crit items among the given ones, 1 = sell first, Mayhem ids too", () => {
    const [a, b] = champs.Jinx;
    const r = critSellRanks("Jinx", [3008, 220000 + b, 3072, a]);
    expect(r.get(a)).toBe(1);
    expect(r.get(220000 + b)).toBe(2);
    expect(r.has(3008)).toBe(false);
    expect(critSellRanks("Jinx", [a, 3008]).size).toBe(0); // one crit item: nothing to choose
    expect(critSellRanks("Nobody", [a, b]).size).toBe(0);
  });
  it("rides on the overlay feed for the apps", () => {
    // a bare entry is enough: the field comes from the champion's id alone
    const bare = (id: string) => ({ id, name: id, items: [], rest: [], full: [], later: [] }) as unknown as QuickBuild;
    expect(overlayChampion(bare("Jinx"), { destiny: null }).critSell).toEqual(champs.Jinx);
    expect("critSell" in overlayChampion(bare("Yasuo"), { destiny: null })).toBe(false);
  });
});
