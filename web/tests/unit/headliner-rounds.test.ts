import { describe, expect, it } from "vitest";
import { HACKED_TIER_UP, RULES, partnerOdds, picksLeft, rankAugments, regularLeft, rerollAdvice, type Picks } from "@/lib/engine/build-engine";

// Headliner tests (2026-11-28, thread "Test every headliner's effect on picks", research/headliners/).

describe("K/DA's extra pick is not a round (extraRound)", () => {
  it("counts nothing new without the app's extra-pick fields", () => {
    // same as before: 4 regular screens + 0.93 expected from K/DA, minus the pick being made and those taken
    expect(picksLeft(2, "K/DA")).toBeCloseTo(4 + 0.93 - 1 - 2, 9);
    expect(regularLeft(2)).toBe(1);
  });

  it("an extra pick already taken leaves the regular rounds whole and the expected extra used up", () => {
    // taken: round 1, round 2 and the K/DA pick; now picking round 3 -> one regular round (15) left, no extra
    expect(regularLeft(3, { extraTaken: 1 })).toBe(1);
    expect(picksLeft(3, "K/DA", { extraTaken: 1 })).toBe(1);
  });

  it("the extra screen itself is not a regular round", () => {
    // taken: rounds 1 and 2; the K/DA screen is up -> rounds 3 and 4 still to come
    expect(regularLeft(2, { extraScreen: true })).toBe(2);
    expect(picksLeft(2, "K/DA", { extraScreen: true })).toBe(2);
  });

  it("partner odds after an early K/DA pick still count the regular round left", () => {
    const before = partnerOdds(3, "gold", 20, { headliner: "K/DA", tier: "gold" });
    const after = partnerOdds(3, "gold", 20, { headliner: "K/DA", tier: "gold", extraTaken: 1 });
    // without the field the last regular round was mistaken for most of an extra screen (0.93 of one)
    expect(after).toBeGreaterThan(before);
  });

  it("is a switch", () => {
    RULES.extraRound.on = false;
    try {
      expect(picksLeft(3, "K/DA", { extraTaken: 1 })).toBeCloseTo(4 + 0.93 - 1 - 3, 9);
    } finally {
      RULES.extraRound.on = true;
    }
  });
});

describe("Command Line's hacked reroll is worth the tier above (hackedTierUp)", () => {
  // 12 Gold augments 6.0 down to 0.5 points and 8 Prismatic ones 3.0 down to -0.5 (the lift scale every tier shares)
  const g = Array.from({ length: 12 }, (_, n) => [200 + n, 0.06 - n * 0.005, 50, 0, 0.5, 0.05] as [number, number, number, number, number, number]);
  const p = Array.from({ length: 8 }, (_, n) => [400 + n, 0.03 - n * 0.005, 50, 0, 0.5, 0.05] as [number, number, number, number, number, number]);
  const picks = {
    augments: Object.fromEntries([...g.map(([id]) => [String(id), [`G${id}`, "gold"]]), ...p.map(([id]) => [String(id), [`P${id}`, "prismatic"]])]),
    champions: { Ashe: [...g, ...p] },
    pairs: {},
    styles: {},
  } as unknown as Picks;

  it("adds the tier-up points to the hacked draw only", () => {
    expect(HACKED_TIER_UP.prismatic).toBeGreaterThan(HACKED_TIER_UP.gold);
    const ranked = rankAugments(picks, "Ashe", []);
    const offered = [207, 208, 209].map((id) => ranked.find((a) => a.id === id)!);
    const on = rerollAdvice(picks, ranked, offered, [], { headliner: "Command Line" })!;
    RULES.hackedTierUp.on = false;
    try {
      const off = rerollAdvice(picks, ranked, offered, [], { headliner: "Command Line" })!;
      expect(on.hacked).toBe(true);
      expect(on.gain).toBeGreaterThan(off.gain);
      // plain screens are untouched
      const plainOn = rerollAdvice(picks, ranked, offered, []);
      RULES.hackedTierUp.on = true;
      expect(rerollAdvice(picks, ranked, offered, [])).toEqual(plainOn);
    } finally {
      RULES.hackedTierUp.on = true;
    }
  });
});
