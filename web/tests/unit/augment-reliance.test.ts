import { describe, expect, it } from "vitest";
import { augmentReliance, noiseFreeSpread, RELIANCE_MIN_AUGMENTS } from "@/lib/augment-reliance";

// Tier List "Augment reliance" from the champion's real augment win rates, chance swings removed (Nico 2026-12-05).
describe("augment reliance", () => {
  const rows = (wrs: number[], games = 1e6) => wrs.map((winRate) => ({ pickRate: 0.1, winRate, games }));

  it("is the spread of the augments' win rates when the samples are big", () => {
    const v = noiseFreeSpread(rows([0.46, 0.48, 0.5, 0.52, 0.54, 0.46, 0.48, 0.5, 0.52, 0.54]))!;
    expect(v).toBeCloseTo(Math.sqrt(0.0008), 3);
  });

  it("takes out the swing that sampling noise alone gives", () => {
    const wrs = [0.49, 0.51, 0.5, 0.49, 0.51, 0.5, 0.49, 0.51, 0.5, 0.5];
    expect(noiseFreeSpread(rows(wrs, 1000))!).toBeLessThan(noiseFreeSpread(rows(wrs, 1e7))!);
    expect(noiseFreeSpread(rows(wrs, 1000))).toBe(0);
  });

  it("needs enough augments with 1,000+ games", () => {
    expect(noiseFreeSpread(rows(Array(RELIANCE_MIN_AUGMENTS - 1).fill(0.5)))).toBeNull();
    expect(noiseFreeSpread(rows(Array(RELIANCE_MIN_AUGMENTS).fill(0.5), 999))).toBeNull();
  });

  it("gives most champions a value, spread out rather than all alike", () => {
    const v = [...augmentReliance().values()];
    expect(v.length).toBeGreaterThan(150);
    expect(Math.max(...v) - Math.min(...v)).toBeGreaterThan(0.01);
    // builds every champion's page once
  }, 120000);
});
