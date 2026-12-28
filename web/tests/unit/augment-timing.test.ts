// Augment results by augment pick (lib/augment-timing.ts): the early / late marks and the real round shares.
import { describe, expect, it } from "vitest";
import { augmentRounds, augmentTiming, roundShares, roundSlope, timingOf, ROUND_MIN_GAMES, type RoundRow } from "@/lib/augment-timing";
import { augmentStages, rarityOdds } from "@/lib/estimates";

const BOUNCING_BEES = 3048;
const WITH_HASTE = 2119;
const HEAVY = 3170;

const rows = (lifts: number[], games = 500_000): RoundRow[] => lifts.map((l, i) => [i + 1, games, 0.5 + l, l]);

describe("early / late marks", () => {
  it("fits the lift's change per round", () => {
    const s = roundSlope(rows([0.03, 0.02, 0.01, 0]))!;
    expect(s.slope).toBeCloseTo(-0.01, 6);
    expect(s.se).toBeLessThan(0.001);
  });

  it("marks a clear fall early and a clear rise late, and leaves a flat or thin one alone", () => {
    expect(timingOf(rows([0.03, 0.02, 0.01, 0]))).toBe("early");
    expect(timingOf(rows([-0.02, -0.01, 0, 0.01]))).toBe("late");
    expect(timingOf(rows([0.001, 0, 0.001, 0]))).toBeUndefined(); // under 0.5 pts per round
    expect(timingOf(rows([0.05, 0], 2_000))).toBeUndefined(); // too few games in each round
    expect(timingOf([[1, ROUND_MIN_GAMES * 10, 0.55, 0.05]])).toBeUndefined(); // one round only
  });

  it("leaves out a round the augment is rarely taken at (Pentakill's cards shift the count)", () => {
    // Bread And Butter on 16.24: 2% of its picks are at pick 2, with a lift 7 points over its usual rounds'
    const bread: RoundRow[] = [[2, 465_548, 0.55, 0.05], [3, 12_240_000, 0.48, -0.02], [4, 10_570_000, 0.476, -0.024]];
    expect(timingOf(bread)).toBeUndefined();
    expect(roundSlope(bread)!.slope).toBeCloseTo(-0.004, 6);
    expect(timingOf([[2, 200_000, 0.55, 0.05], [3, 1_000_000, 0.48, -0.02]])).toBe("early"); // 20% of the usual round's: counted
  });

  it("marks Bouncing Bees early and With Haste late on the live patch, never a Pentakill Empower", () => {
    if (!augmentRounds(BOUNCING_BEES).length) return; // no file for the live patch yet (patch day)
    expect(augmentTiming(BOUNCING_BEES)).toBe("early");
    expect(augmentTiming(WITH_HASTE)).toBe("late");
    expect(augmentTiming(HEAVY)).toBeUndefined();
  });
});

describe("real round shares", () => {
  it("sum to one and feed the estimates' stages", () => {
    const sh = roundShares(BOUNCING_BEES);
    if (!sh) return;
    expect(sh.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 6);
    const st = augmentStages(BOUNCING_BEES);
    expect(st?.real).toBe(true);
    expect(st?.usual).toBe(1);
    // Each round's picks split by rarity, from real picks too: the first pick leans Gold.
    expect(rarityOdds("Gold")?.byStage[0]).toBeGreaterThan(0.5);
  });
});
