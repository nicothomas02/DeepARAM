import { describe, expect, it } from "vitest";
import { champStats, type PatchRow } from "@/lib/tiers";
import { grade, lowerBound } from "@/lib/deepscore";
import { TIER_CUTS, tierOfScore } from "@/lib/deepscore-scale";

const row = (name: string, win_rate: number, pick_rate: number, patch = "16.20", days = 14): PatchRow => ({
  patch, days, name, win_rate, pick_rate, damage: null, tank: null, kp: null, dead: null, augs: "",
});

const solidWidth = (out: ReturnType<typeof champStats>) => {
  const s = out.find((c) => c.name === "Solid")!;
  return s.next_hi! - s.next_lo!;
};

describe("champStats", () => {
  it("returns nothing for no rows or no chosen patches", () => {
    expect(champStats([], new Set(["16.20"]))).toEqual([]);
    expect(champStats([row("Ahri", 0.5, 0.1)], new Set(["16.19"]))).toEqual([]);
  });

  it("gives every champion a tier and a DeepScore, cut by spread", () => {
    const rows = Array.from({ length: 100 }, (_, i) => row(`C${i}`, 0.4 + i * 0.002, 0.05));
    const out = champStats(rows, new Set(["16.20"]));
    expect(out).toHaveLength(100);
    const order = TIER_CUTS.map(([t]) => t);
    // sorted best first: tiers never get better further down, and DeepScore never rises
    out.forEach((c, i) => {
      if (!i) return;
      expect(order.indexOf(c.tier)).toBeGreaterThanOrEqual(order.indexOf(out[i - 1].tier));
      expect(c.deepScore).toBeLessThanOrEqual(out[i - 1].deepScore);
    });
    expect(out[0].name).toBe("C99");
    expect(out[0].tier).toBe("S");
    expect(out.at(-1)!.tier).toBe("D");
    for (const t of order) expect(out.some((c) => c.tier === t)).toBe(true);
    const mean = out.reduce((s, c) => s + c.deepScore, 0) / out.length;
    expect(mean).toBeGreaterThan(48);
    expect(mean).toBeLessThan(52);
  });

  it("does not let a rarely picked champion top the list on a few lucky games", () => {
    const rows = [
      ...Array.from({ length: 20 }, (_, i) => row(`C${i}`, 0.5 + i * 0.001, 0.1)),
      row("Lucky", 0.7, 0.0005),
      row("Solid", 0.56, 0.2),
    ];
    // 100k matches: Lucky has 50 real games, Solid 20,000.
    const out = champStats(rows, new Set(["16.20"]), { "16.20": 100_000 });
    expect(out[0].name).toBe("Solid");
    const lucky = out.find((c) => c.name === "Lucky")!;
    expect(lucky.score).toBeLessThan(0.6);
    expect(lucky.win_rate).toBeCloseTo(0.7);
    // Its next-patch range is wide; Solid's is about the fitted drift.
    expect(lucky.next_hi! - lucky.next_lo!).toBeGreaterThan(solidWidth(out) * 3);
  });

  it("keeps a rare champion's lead when its games are plentiful (fitted on past patches)", () => {
    const rows = [
      ...Array.from({ length: 20 }, (_, i) => row(`C${i}`, 0.5 + i * 0.001, 0.1)),
      row("Rare", 0.56, 0.005),
      row("Popular", 0.54, 0.2),
    ];
    // 50M matches: Rare still has 250,000 games, so its lead is real and carries over like anyone's.
    const out = champStats(rows, new Set(["16.20"]), { "16.20": 50_000_000 });
    expect(out[0].name).toBe("Rare");
    const rare = out.find((c) => c.name === "Rare")!;
    expect(rare.next!).toBeGreaterThan(0.55);
    expect(rare.next_lo!).toBeLessThan(rare.next!);
    expect(rare.next_hi!).toBeGreaterThan(rare.next!);
  });

  it("weights patches by pick rate times days, older patches at half, and keeps shares summing to 1", () => {
    const rows = [row("A", 0.6, 0.1, "16.19", 7), row("A", 0.4, 0.1, "16.20", 21), row("B", 0.5, 0.1, "16.19", 7), row("B", 0.5, 0.1, "16.20", 21)];
    const out = champStats(rows, new Set(["16.19", "16.20"]));
    const a = out.find((c) => c.name === "A")!;
    // 16.19's 7 days count as 3.5 next to 16.20's 21
    expect(a.win_rate).toBeCloseTo((0.6 * 3.5 + 0.4 * 21) / 24.5);
    expect(a.patches).toBe(2);
    expect(out.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1);
  });

  it("ignores missing and non-finite stats instead of returning NaN", () => {
    const rows = [{ ...row("A", 0.5, 0.1), damage: 0.3 }, { ...row("A", 0.5, 0.1, "16.21"), damage: Number.NaN }];
    const [a] = champStats(rows, new Set(["16.20", "16.21"]));
    expect(a.damage).toBeCloseTo(0.3);
    expect(a.tank).toBeNull();
  });

  it("names the latest patch's augments and skips unknown ids", () => {
    const rows = [{ ...row("A", 0.5, 0.1), augs: "not-an-augment" }];
    expect(champStats(rows, new Set(["16.20"]))[0].top_augments).toBe("");
  });
});

describe("DeepScore", () => {
  it("ranks a sure thing above a slightly better long shot", () => {
    expect(lowerBound(0.53, 20000, 0.5, 250)).toBeGreaterThan(lowerBound(0.54, 200, 0.5, 250));
  });

  it("puts the average at 50 and keeps scores within 0 to 100", () => {
    const g = grade([0.4, 0.5, 0.5, 0.5, 0.6, 0.9]);
    for (const { deepScore } of g) {
      expect(deepScore).toBeGreaterThanOrEqual(0);
      expect(deepScore).toBeLessThanOrEqual(100);
    }
    expect(grade([0.5, 0.5])[0]).toEqual({ deepScore: 50, tier: "B", edge: 0 });
    expect(grade([])).toEqual([]);
  });

  it("gives each value its lead over the list average in win-rate points", () => {
    const g = grade([0.48, 0.5, 0.52]);
    expect(g.map((x) => x.edge)).toEqual([-2, 0, 2]);
  });

  it("cuts tiers on the rounded score, so the badge colour always matches the printed cuts", () => {
    expect([100, 70, 69, 59, 58, 44, 43, 32, 31, 0].map(tierOfScore)).toEqual(["S", "S", "A", "A", "B", "B", "C", "C", "D", "D"]);
    for (const { deepScore, tier } of grade([0.4, 0.45, 0.48, 0.5, 0.5, 0.51, 0.53, 0.56, 0.6, 0.7])) expect(tier).toBe(tierOfScore(deepScore));
  });
});

describe("Fitted next-patch estimate", () => {
  const fit = { b: 0.9, k: 0, s0: 0.01, s1: 0, q50: 0.4, q80: 1, q95: 2 };
  it("keeps b of a lead and widens with sampling noise", async () => {
    const { nextPatch, trueSpread } = await import("@/lib/deepscore");
    const plain = nextPatch(0.6, 1, 0.5, fit);
    expect(plain.est).toBeCloseTo(0.59);
    expect(plain.sd).toBeCloseTo(0.01);
    const noisy = nextPatch(0.6, 1, 0.5, fit, { v: 0.0004, tau2: 0.0004 });
    expect(noisy.est).toBeCloseTo(0.545); // half the lead is noise
    expect(noisy.sd).toBeGreaterThan(plain.sd);
    expect(trueSpread([0.5, 0.5], [0.1, 0.1])).toBeGreaterThan(0);
  });
});

// Build rows (Nico 2026-11-28, "own row per build"; data/estimates/tier_splits.json, lib/tiers.ts SPLIT_GAP).
describe("champStats build rows", () => {
  const rows = Array.from({ length: 60 }, (_, i) => row(`C${i}`, 0.44 + i * 0.002, 0.05));
  const plain = champStats(rows, new Set(["16.20"]), { "16.20": 40_000_000 });
  const mid = "C30";

  it("splits a champion whose builds' DeepScores differ by SPLIT_GAP or more, leaving everyone else's score alone", () => {
    const out = champStats(rows, new Set(["16.20"]), { "16.20": 40_000_000 }, false, undefined, {
      [mid]: [
        { style: "enchanter", share: 0.4, lead: 0.03 },
        { style: "ap", share: 0.6, lead: -0.02 },
      ],
    });
    expect(out).toHaveLength(61);
    const mine = out.filter((c) => c.name === mid);
    expect(mine.map((c) => c.build).sort()).toEqual(["ap", "enchanter"]);
    const ench = mine.find((c) => c.build === "enchanter")!;
    const ap = mine.find((c) => c.build === "ap")!;
    expect(ench.deepScore).toBeGreaterThan(ap.deepScore + 7);
    expect(ench.win_rate).toBeCloseTo(0.44 + 30 * 0.002 + 0.03, 6);
    expect(ench.pick_rate).toBeCloseTo(0.05 * 0.4, 6);
    expect(ench.champ_win_rate).toBeCloseTo(0.44 + 30 * 0.002, 6);
    // On the champions' own scale: nobody else's DeepScore moves.
    for (const c of out.filter((c) => !c.build)) expect(c.deepScore).toBe(plain.find((p) => p.name === c.name)!.deepScore);
    // Still best first.
    out.forEach((c, i) => i && expect(c.score).toBeLessThanOrEqual(out[i - 1].score));
  });

  it("keeps one row when the builds score close together (Ashe's crit and AP)", () => {
    const out = champStats(rows, new Set(["16.20"]), { "16.20": 40_000_000 }, false, undefined, {
      [mid]: [
        { style: "crit", share: 0.38, lead: 0.0017 },
        { style: "ap", share: 0.62, lead: -0.001 },
      ],
    });
    expect(out).toHaveLength(60);
    expect(out.find((c) => c.name === mid)!.build).toBeUndefined();
    expect(out.find((c) => c.name === mid)!.deepScore).toBe(plain.find((p) => p.name === mid)!.deepScore);
  });
});
