import { describe, expect, it } from "vitest";
import { AUGMENT_ITEMS, pairFits } from "@/lib/engine/build-engine";
import { augmentSwaps } from "@/lib/augment-swaps";

// Augment -> item patterns only on the kinds of champion they hold on (pairFits, champion deep review 2026-11-28).
describe("pairFits", () => {
  const purist = AUGMENT_ITEMS.find((p) => p.augmentName === "Purist - Caster" && p.itemName === "Nashor's Tooth")!;
  const dual = AUGMENT_ITEMS.find((p) => p.augmentName === "Dual Wield" && p.itemName === "Blade of The Ruined King")!;

  it("reads the archive's per-kind verdict", () => {
    expect(pairFits(purist, { ap: 0.02, ad: 0.98 })).toBe(false);
    expect(pairFits(purist, { ap: 0.99, ad: 0.01 })).toBe(true);
    // 11 of the 12 mages who built it were Kai'Sa: a verdict one champion carries is no verdict (null).
    expect(pairFits(dual, { ap: 1, ad: 0 })).toBeNull();
    expect(dual.classes?.ap?.top_builder_share).toBeGreaterThan(0.9);
    expect(pairFits(dual, { ap: 0, ad: 1 })).toBe(true);
    expect(pairFits(dual, undefined)).toBeNull();
  });

  it("keeps Purist - Caster's Nashor's Tooth tip off a physical-damage champion on the site", () => {
    const pool = [{ items: [3115], pickRate: 0.01 }];
    const swaps = (typeShare: { ap: number; ad: number }) =>
      augmentSwaps([{ id: purist.augment, name: "Purist - Caster", pickRate: 0.01 }], [3031], pool, () => [], (i: number) => (i === 3115 ? "Nashor's Tooth" : undefined), [], typeShare);
    expect(swaps({ ap: 0.02, ad: 0.98 }).some((s) => s.item === 3115)).toBe(false);
    expect(swaps({ ap: 0.95, ad: 0.05 }).some((s) => s.item === 3115)).toBe(true);
  });
});
