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
});
