// A build tab's swapped path (lib/style-path.ts): the Full build and "Items 4 to 6" count the path's legendaries the
// same way, and a swapped-in item brings its own numbers (Nico 2026-12-05: AP Zeri's DeepBuild showed Void Staff as
// the 6th item with Hextech Gunblade's 62 while the path had it 5th, and left the 5th slot without its pick).
import { describe, expect, it } from "vitest";
import type { ItemRow } from "@/lib/card-score";
import { styleTabSim, type BuildOption } from "@/lib/champion-page";
import { pathOf, slotPicks, swapPath } from "@/lib/style-path";

const SHADOWFLAME = 4645, MALIGNANCE = 3118, RABADON = 3089, LICH_BANE = 3100, GUNBLADE = 3146, NASHOR = 3115, VOID = 3135, ZHONYA = 3157;
const BOOTS = 3020;
const row = (id: number, deepScore: number, winRate: number): ItemRow => ({ items: [id], deepScore, winRate, pickRate: 0.01, lift: 0 });

// AP Zeri as the page builds the tab: three core legendaries with boots second, then the 4th and 5th picks, and the
// options players buy in each slot.
const zeriAp = (): ItemRow => ({
  items: [SHADOWFLAME, MALIGNANCE, RABADON],
  boots: BOOTS,
  bootsAt: 1,
  winRate: 0.41,
  pickRate: 0.05,
  lift: -0.054,
  full: [row(LICH_BANE, 44, 0.432), row(GUNBLADE, 62, 0.478)],
  slots: [
    { slot: 4, items: [row(LICH_BANE, 44, 0.432), row(NASHOR, 42, 0.428), row(ZHONYA, 41, 0.424)] },
    { slot: 5, items: [row(GUNBLADE, 62, 0.478)] },
    { slot: 6, items: [row(VOID, 37, 0.417)] },
  ],
});
const legendaries = (core: ItemRow) => pathOf(core).map((x) => x.id).filter((id) => id !== core.boots);

describe("a build tab's swapped path", () => {
  const popular = zeriAp();
  const sim = styleTabSim("Zeri", { style: "ap", main: false, core: popular } as Pick<BuildOption, "style" | "core" | "main">)!;
  const deep = swapPath(popular, sim.recommended);

  it("takes the simulator's items in the places of the ones they replace", () => {
    expect(pathOf(deep).map((x) => x.id)).toEqual([SHADOWFLAME, BOOTS, NASHOR, RABADON, LICH_BANE, VOID]);
    expect(pathOf(popular).map((x) => x.id)).toEqual([SHADOWFLAME, BOOTS, MALIGNANCE, RABADON, LICH_BANE, GUNBLADE]);
  });

  it("each of the 4th to 6th slots leads with the path's own legendary in that place, boots not counted", () => {
    for (const core of [popular, deep]) {
      const picks = slotPicks(core);
      const legs = legendaries(core);
      for (const [slot, r] of Object.entries(picks)) expect(r.items[0]).toBe(legs[Number(slot) - 1]);
      expect(Object.keys(picks).map(Number)).toEqual([4, 5]);
    }
    expect(slotPicks(deep)[5].items[0]).toBe(VOID);
  });

  it("a swapped-in item carries its own numbers, never the replaced item's", () => {
    const v = slotPicks(deep)[5];
    expect(v.deepScore).toBe(37);
    expect(v.winRate).toBeCloseTo(0.417);
  });

  it("an item the path now holds in its core is no longer a slot option", () => {
    expect(deep.slots!.flatMap((s) => s.items.map((r) => r.items[0]))).not.toContain(NASHOR);
    expect(popular.slots!.flatMap((s) => s.items.map((r) => r.items[0]))).toContain(NASHOR);
  });
});
