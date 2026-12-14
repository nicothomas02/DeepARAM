import { describe, expect, it } from "vitest";
import { GET } from "@/app/data/damage-types.json/route";
import type { Kinds } from "@/lib/engine/build-engine";

// 2026-11-28 replay of every archived game through the engine (web/tests/unit/engine-sanity.test.ts): items took the
// stats of an Arena item sharing their last four digits, and champions their Data Dragon rating over measured damage.
describe("damage types feed", () => {
  const feed = async () => (await GET().json()) as Kinds;

  it("gives each item its own stats, not those of another item with the same last four digits", async () => {
    const k = await feed();
    expect(k.items["3084"] ?? []).not.toContain("ad"); // Heartsteel (773084 is Innervating Locket)
    expect(k.items["3109"] ?? []).not.toContain("ad"); // Knight's Vow (773109 is Madred's Bloodrazor)
    expect(k.items["3050"] ?? []).not.toContain("ad"); // Zeke's Convergence (773050 is Stark's Fervor)
    expect(k.items["3161"]).toContain("ad"); // Spear of Shojin (773161 is Moonflair Spellblade)
    expect(k.items["3161"]).not.toContain("ap");
    expect(k.items["3073"]).toContain("ult"); // Experimental Hexplate works through the ultimate
  });

  it("reads each item as Mayhem's shop sells it, from the holder's own stats", async () => {
    const k = await feed();
    // Rite of Ruin: the Mayhem copy (123430) differs from the base copy's "Rite Of Ruin" only in case
    expect(k.recipes["3430"]?.[0]).toBe("Rite of Ruin");
    expect(k.recipes["3430"]?.[1]).toBeGreaterThanOrEqual(2000);
    // attack speed a passive gives allies isn't the holder's: Ardent Censer is an AP item, Bandlepipes no damage item
    expect(k.items["3504"]).toContain("ap");
    expect(k.items["3504"]).not.toContain("ad");
    expect(k.items["3504"]).not.toContain("as");
    expect(k.items["2524"] ?? []).not.toContain("ad");
    expect(k.items["3115"]).toEqual(expect.arrayContaining(["ap", "as"])); // Nashor's Tooth's own attack speed stays
    expect(k.items["3039"]).toContain("haste"); // Atma's Reckoning: own stat without a shop category
  });

  it("reads each champion's damage type from measured games where there are enough", async () => {
    const k = await feed();
    expect(k.champions.Qiyana).toBeLessThan(0.5); // Data Dragon rates her all magic
    for (const c of ["Seraphine", "Vex", "TwistedFate", "Gwen"]) expect(k.champions[c], c).toBeGreaterThan(0.5);
    expect(k.champions.Lux).toBeGreaterThan(0.8);
    expect(k.champions.Jinx).toBeLessThan(0.2);
  });
});

describe("upgrades", () => {
  // Lux 2026-12-11: the after-game build left out Diadem of Songs, a free upgrade the shop never sells.
  it("lists items you can hold but never buy, and keeps them out of the shop's recipes", async () => {
    const k = (await GET().json()) as Kinds & { upgrades?: Record<string, [string, number]> };
    expect(k.upgrades?.["2530"]?.[0]).toBe("Diadem of Songs");
    expect(k.recipes["2530"]).toBeUndefined();
    expect(k.upgrades?.["3504"]).toBeUndefined(); // Ardent Censer is sold: it stays a recipe
  });
});
