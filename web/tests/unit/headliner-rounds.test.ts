import { describe, expect, it } from "vitest";
import { HACKED_TIER_UP, RULES, STAT_GOLD, partnerOdds, stickerValue, type Kinds, type OverlayChamp, picksLeft, rankAugments, regularLeft, rerollAdvice, type Picks } from "@/lib/engine/build-engine";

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

describe("HEARTSTEEL stickers with augments that convert or multiply their stats (stickerSynergy)", () => {
  const icon = (id: number) => ({ name: String(id), icon: `/x/${id}.png` });
  const kinds = { champions: { Mage: 1, Marksman: 0, Tank: 0 }, items: { "1": ["ap", "haste"], "2": ["ad", "as"], "3": ["armor"] }, boots: [], recipes: {} } as unknown as Kinds;
  const mage = { id: "Mage", items: [icon(1)] } as OverlayChamp;
  const adc = { id: "Marksman", items: [icon(2)] } as OverlayChamp;
  const tank = { id: "Tank", items: [icon(3)] } as OverlayChamp;
  const picks = { augments: {}, champions: {}, pairs: {}, styles: {} } as unknown as Picks;
  const gold = (m: string, c: OverlayChamp, held: number[] = [], level = 1) => stickerValue(m, c, kinds, picks, level, held)!.gold;

  it("Yone + Purist - Caster: the attack speed becomes 26 haste a mage uses", () => {
    expect(gold("Yone", mage)).toBe(1000);
    expect(gold("Yone", mage, [2018])).toBe(Math.round(40 * 0.65 * STAT_GOLD.haste) + 1000);
  });

  it("Ezreal + ADAPt / escAPADe: both halves count, converted and amplified", () => {
    const avg = 9.5;
    expect(gold("Ezreal", mage)).toBe(Math.round(4 * avg * STAT_GOLD.ap));
    expect(gold("Ezreal", mage, [1205])).toBe(Math.round((4 * avg + 4 * avg * 1.66666) * 1.15 * STAT_GOLD.ap));
    expect(gold("Ezreal", adc, [1206])).toBe(Math.round((4 * avg + 4 * avg * 0.6) * 1.15 * STAT_GOLD.ad));
    expect(gold("Ezreal", adc, [1007])).toBeGreaterThan(gold("Ezreal", adc));
  });

  it("Sett + Goliath / Gift of the Drowned: more health, and lethality from it", () => {
    expect(gold("Sett", tank, [1041])).toBe(Math.round(30 * 9.5 * 1.35 * STAT_GOLD.hp));
    expect(gold("Sett", adc, [3063])).toBeGreaterThan(gold("Sett", adc));
  });

  it("K'Sante's level moves by-level augments one step", () => {
    expect(gold("K'Sante", mage, [1097])).toBe(600 + Math.round((60 / 17) * STAT_GOLD.ap));
  });

  it("counts the card the sticker is on, ignores unrelated augments, and is a switch", () => {
    expect(gold("Yone", mage, [1022])).toBe(gold("Yone", mage));
    RULES.stickerSynergy.on = false;
    try {
      expect(gold("Yone", mage, [2018])).toBe(1000);
    } finally {
      RULES.stickerSynergy.on = true;
    }
  });
});

describe("Debonair's card gold breaks ties between close cards (debonairNearTie)", () => {
  // 12 Gold augments 6.0 down to 0.5 points, each with a 0.5-point standard error
  const g = Array.from({ length: 12 }, (_, n) => [200 + n, 0.06 - n * 0.005, 50, 0, 0.5, 0.05] as [number, number, number, number, number, number]);
  const picks = { augments: Object.fromEntries(g.map(([id]) => [String(id), [`G${id}`, "gold"]])), champions: { Ashe: g }, pairs: {}, styles: {} } as unknown as Picks;
  const ranked = rankAugments(picks, "Ashe", []);
  const card = (id: number, gold: number) => ({ ...ranked.find((a) => a.id === id)!, gold });

  it("takes the richer card inside the noise band, never one outside it", () => {
    // 6.0 vs 5.5 points (inside 1.96 x 0.71) and 3.0 (outside)
    const offered = [card(200, 0), card(201, 700), card(206, 900)];
    expect(rerollAdvice(picks, ranked, offered, [], { headliner: "Debonair", champ: "Ashe" })!.best).toBe(201);
    // without the champion only exact ties count, so the top score stays
    expect(rerollAdvice(picks, ranked, offered, [], { headliner: "Debonair" })!.best).toBe(200);
    RULES.debonairNearTie.on = false;
    try {
      expect(rerollAdvice(picks, ranked, offered, [], { headliner: "Debonair", champ: "Ashe" })!.best).toBe(200);
    } finally {
      RULES.debonairNearTie.on = true;
    }
  });
});
