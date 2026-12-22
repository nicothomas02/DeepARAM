import { describe, expect, it } from "vitest";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { buyNow, RULES, type Kinds } from "@/lib/engine/build-engine";
import { feed } from "./feed";

// partPick (Nico 2026-12-05, chose the full rule): short of the next item on death, which parts to buy.
describe("partPick: parts to buy toward the next item", () => {
  it("is on", () => expect(RULES.partPick.on).toBe(true));

  it("puts an anti-heal part first only against healers", async () => {
    const k = (await feed(kindsGET)) as Kinds;
    // Morellonomicon: Oblivion Orb (800), Blasting Wand (850), Kindlegem (800)
    expect(buyNow(k, 3165, new Set(), 900, undefined, true)?.id).toBe(3916);
    expect(buyNow(k, 3165, new Set(), 900, undefined, false)?.id).toBe(1026);
  });

  it("follows the simulator's order for the champion", async () => {
    const k = (await feed(kindsGET)) as Kinds;
    // Ahri's Lich Bane: Sheen ranks first (data/part-ranks.json)
    expect(buyNow(k, 3100, new Set(), 950, "Ahri")?.id).toBe(3057);
  });

  it("names a cheaper part's own part when no direct part is affordable", async () => {
    const k = (await feed(kindsGET)) as Kinds;
    const b = buyNow(k, 3100, new Set(), 500);
    expect(b?.whole).toBe(false);
    expect(b?.id).toBe(1052); // Amplifying Tome (400), inside Aether Wisp
  });

  it("buys a second part with the gold left, never one inside the first", async () => {
    const k = (await feed(kindsGET)) as Kinds;
    const b = buyNow(k, 3165, new Set(), 1700, undefined, false);
    expect(b?.id).toBe(1026);
    expect(b?.also?.id).toBe(3916);
    expect((b?.cost ?? 0) + (b?.also?.cost ?? 0)).toBeLessThanOrEqual(1700);
  });

  it("prices a part less what you hold of it", async () => {
    const k = (await feed(kindsGET)) as Kinds;
    // holding Amplifying Tome, Aether Wisp costs 500 more
    const b = buyNow(k, 3100, new Set([1052]), 520);
    expect(b?.id).toBe(3113);
    expect(b?.cost).toBe(500);
  });

  // Nico's Riven game 2026-12-15: "next item components were incomplete", parts that repeat in a recipe (Caulfield's
  // Warhammer is Long Sword + Glowing Mote + Long Sword)
  it("counts a part the recipe names twice once per copy you hold", async () => {
    const k = (await feed(kindsGET)) as Kinds;
    expect(k.recipes[3133][2].filter((c) => c === 1036)).toHaveLength(2);
    // nothing held, 700 gold: both Long Swords, side by side
    const two = buyNow(k, 3133, new Set(), 700, undefined, false, []);
    expect([two?.id, two?.also?.id]).toEqual([1036, 1036]);
    // one Long Sword held: the second one still shows (one of each held hid it)
    const one = buyNow(k, 3133, new Set([1036]), 400, undefined, false, [1036]);
    expect(one?.id).toBe(1036);
    // both held: what's left is the Glowing Mote, and the shop takes both swords off the price
    const both = buyNow(k, 3133, new Set([1036]), 300, undefined, false, [1036, 1036]);
    expect(both?.id).toBe(2022);
    expect(buyNow(k, 3133, new Set([1036]), k.recipes[3133][1] - 700, undefined, false, [1036, 1036])?.whole).toBe(true);
  });

  it("takes parts held inside a missing part off the price", async () => {
    const k = (await feed(kindsGET)) as Kinds;
    // Eclipse: Caulfield's Warhammer + Pickaxe + Long Sword. Holding two Long Swords: one fills Eclipse's own Long Sword,
    // the other goes into the Caulfield's, so the Warhammer costs one sword less
    const b = buyNow(k, 6692, new Set([1036]), 2000, undefined, false, [1036, 1036]);
    const cauld = k.recipes[3133][1] - k.recipes[1036][1];
    expect(b?.whole).toBe(false);
    expect([b?.id, b?.also?.id]).toContain(3133);
    const c = b?.id === 3133 ? b.cost : b?.also?.cost;
    expect(c).toBe(cauld);
    const full = k.recipes[6692][1] - 2 * k.recipes[1036][1];
    expect(buyNow(k, 6692, new Set([1036]), full, undefined, false, [1036, 1036])?.whole).toBe(true);
  });

  // 2026-12-22: Buy now named a part on 243 of 764 recorded shop visits that the full inventory can't hold.
  it("names only what fits in six slots", async () => {
    const k = (await feed(kindsGET)) as Kinds;
    const full = [3089, 3157, 3020, 3135, 4645, 1056]; // six slots, nothing of Morellonomicon's
    expect(buyNow(k, 3165, new Set(full), 1700, undefined, false, full)).toBeNull();
    expect(buyNow(k, 3165, new Set(full), 5000, undefined, false, full)).toBeNull();
    // one slot free: one part, not two
    const five = full.slice(0, 5);
    const one = buyNow(k, 3165, new Set(five), 1700, undefined, false, five);
    expect(one?.id).toBe(1026);
    expect(one?.also).toBeUndefined();
    // full, but a held Amplifying Tome gives its slot to the Aether Wisp built from it (Lich Bane), or to the item itself
    const tome = [...five, 1052];
    expect(buyNow(k, 3100, new Set(tome), 600, undefined, false, tome)?.id).toBe(3113);
    expect(buyNow(k, 3100, new Set(tome), 5000, undefined, false, tome)?.whole).toBe(true);
    // a Stat Bonus takes no slot
    expect(buyNow(k, 3165, new Set(five), 900, undefined, false, [...five, 6032])?.id).toBe(1026);
  });
});
