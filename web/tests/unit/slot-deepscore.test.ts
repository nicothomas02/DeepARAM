import { describe, expect, it } from "vitest";
import { championPage, slotDeepScores } from "@/lib/champion-page";
import { slotAll } from "@/lib/slot-options";
import { readRepoJson } from "@/lib/repo-data";
import championIds from "@/data/champion-ids.json";
import type { SlotCounts } from "@/lib/card-score";

// All items' slot filter (Nico 2026-12-12: "see if deepscore can be adjusted for item when taken at certain slot like
// first"): each slot ranks by the items' DeepScores for that slot; with no slot data an item keeps its overall score.
describe("slot DeepScores", () => {
  const counts = (alias: string) =>
    readRepoJson<{ champions: Record<string, SlotCounts> }>("data/estimates/item_slots.json")?.champions[String((championIds as Record<string, number>)[alias])];
  for (const alias of ["Zeri", "Ahri", "Garen"])
    it(`${alias}: slot scores stay on the page's scale, ranked best first`, () => {
      const p = championPage(alias)!;
      const at = slotDeepScores(alias, p.items);
      expect(at).toHaveLength(6);
      const overall = new Map(p.items.map((r) => [r.items[0], r.deepScore]));
      for (const m of at)
        for (const [id, v] of m) {
          if (v === undefined || overall.get(id) === undefined) continue;
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(100);
          // the slot change is a few win-rate points at most: the score moves, it doesn't jump the scale
          expect(Math.abs(v - overall.get(id)!)).toBeLessThan(25);
        }
      const views = slotAll(p.items, counts(alias), [], undefined, at);
      for (const v of views) {
        const s = v.deep.map((o) => o.deepScore ?? -1);
        expect([...s].sort((a, b) => b - a)).toEqual(s);
      }
      if (process.env.SHOW && alias === "Zeri") console.log(JSON.stringify(views[0].deep.map((o) => [o.id, o.deepScore, overall.get(o.id), Math.round(o.share * 100)])));
    });

  // Nico chose "All three" (2026-12-12): the No augments | Any augments switch covers the slots too; Any scores every
  // buyer, augment-driven ones in, so an item augments lead to (Zeri's) moves while the slot ranking keeps its scale.
  it("Zeri: Any augments slot scores count the augment-driven buyers", () => {
    const p = championPage("Zeri")!;
    const no = slotDeepScores("Zeri", p.items), any = slotDeepScores("Zeri", p.items, true);
    expect(any).toHaveLength(6);
    const moved = [...no[0]].filter(([id, v]) => v !== undefined && any[0].get(id) !== undefined && any[0].get(id) !== v);
    expect(moved.length).toBeGreaterThan(0);
    for (const m of any)
      for (const v of m.values()) {
        if (v === undefined) continue;
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
    if (process.env.SHOW) console.log(JSON.stringify([...no[0]].map(([id, v]) => [id, v, any[0].get(id)])));
  });
});
