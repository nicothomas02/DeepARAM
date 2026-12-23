// Real augment pairs (lib/real-pairs.ts) and what they do to the rule pairs (lib/augment-synergy.ts), plus what augment
// holders build more (lib/augment-real-items.ts).
import { describe, expect, it } from "vitest";
import { augmentRealItems, SHIFT_POINTS } from "@/lib/augment-real-items";
import { augmentSynergy } from "@/lib/augment-synergy";
import { champList } from "@/lib/champions";
import { pairPoints, pairPointsVersion } from "@/lib/pair-points";
import { comboPotential, synergyWith } from "@/lib/synergy-picks";
import { PAIR_MIN_GAMES, PAIR_POINTS, pairKey, pairVerdict, realPairs, type RealPair } from "@/lib/real-pairs";

const pair = (games: number, winRate: number, lift: number): RealPair => {
  const h = 1.96 * Math.sqrt((winRate * (1 - winRate)) / games);
  return { a: 1, b: 2, games, winRate, expected: winRate - lift, lift, low: lift - h, high: lift + h };
};

describe("real pair verdicts", () => {
  it("proves a pair whose whole range sits a point or more above zero", () => {
    expect(pairVerdict(pair(50_000, 0.55, 0.03))).toBe("proven");
    expect(pairVerdict(pair(50_000, 0.55, PAIR_POINTS + 0.002))).toBeUndefined(); // range reaches under a point
  });

  it("calls a pair clashing when its whole range sits a point or more below", () => {
    expect(pairVerdict(pair(50_000, 0.45, -0.03))).toBe("clashing");
  });

  it("says nothing on few games or no data", () => {
    expect(pairVerdict(pair(PAIR_MIN_GAMES - 1, 0.6, 0.1))).toBeUndefined();
    expect(pairVerdict(undefined)).toBeUndefined();
    expect(pairKey(5, 2)).toBe("2-5");
  });
});

describe("rule pairs meet real games", () => {
  it("keeps no rule pair whose real games clearly go the other way, and marks the backed ones", () => {
    let proven = 0;
    for (const { id } of champList()) {
      const real = realPairs(id);
      if (!real.size) continue;
      for (const s of augmentSynergy(id, [...real.values()].flatMap((p) => [p.a, p.b]))) {
        const v = pairVerdict(real.get(pairKey(s.a, s.b)));
        const sign = Math.sign(s.order ? Math.max(...s.order) : s.points);
        if (v && sign) expect(v === "proven").toBe(sign > 0);
        if (s.proven) proven++;
      }
    }
    expect(proven).toBeGreaterThan(50);
  });
});

describe("real results set the pair points, hand rules fill in where games are thin (Nico 2026-12-22)", () => {
  const all = (id: string) => augmentSynergy(id, [...pairPoints(id).flatMap(([a, b]) => [a, b]), ...realPairs(id).values()].flatMap((x) => (typeof x === "number" ? [x] : [x.a, x.b])));

  it("every pair games speak for carries their points, and a reason only when it agrees with them", () => {
    let real = 0, reasons = 0, hand = 0;
    const wrong: string[] = []; // one check at the end: 100,000 pairs is too many expect() calls for a slow runner
    for (const { id } of champList()) {
      const points = new Map(pairPoints(id).map(([a, b, p]) => [pairKey(a, b), p]));
      const seen = new Set<string>();
      for (const s of all(id)) {
        const key = pairKey(s.a, s.b);
        if (seen.has(key)) wrong.push(`${id} ${key} twice`);
        seen.add(key);
        const p = points.get(key);
        if (p === undefined) hand++;
        else {
          if (s.points !== p) wrong.push(`${id} ${key} ${s.points} instead of ${p}`);
          if (s.rule) reasons++;
          else real++;
        }
        if (!s.rule && s.why) wrong.push(`${id} ${key} has a reason`);
      }
    }
    expect(wrong).toEqual([]);
    expect(real).toBeGreaterThan(10_000);
    expect(reasons).toBeGreaterThan(5_000);
    expect(hand).toBeGreaterThan(0);
  });

  it("Gift of the Drowned no longer gains from Steel Your Heart (real games: clearly worse together)", () => {
    const [gift, heart] = [1152, 3063];
    let n = 0;
    for (const { id } of champList())
      for (const s of augmentSynergy(id, [gift, heart])) {
        expect(s.points).toBeLessThan(0);
        n++;
      }
    expect(n).toBeGreaterThan(20);
  });

  it("a new patch keeps the last one's points until it has a file, and a future file waits", () => {
    expect(pairPointsVersion(["16.9", "16.24", "16.23"], "16.24")).toBe("16.24");
    expect(pairPointsVersion(["16.9", "16.24"], "17.1")).toBe("16.24");
    expect(pairPointsVersion(["16.23", "16.24"], "16.23")).toBe("16.23");
    expect(pairPointsVersion([], "16.24")).toBeUndefined();
  });

  it("a real pair without a reason counts on the page like the apps: held, and as combo potential", () => {
    const p = [{ a: 1, b: 2, points: 3, rule: false, real: true as const }];
    expect(synergyWith(p, [1]).get(2)?.total).toBeCloseTo(0.03, 6);
    expect(comboPotential(p, [], new Set([1, 2]), 4).get(1)?.with).toBe(2);
  });
});

describe("what augment holders build more", () => {
  it("lists only items holders build clearly more than the champion's players overall", () => {
    let champions = 0;
    for (const { id } of champList()) {
      const byAug = augmentRealItems(id);
      if (Object.keys(byAug).length) champions++;
      for (const items of Object.values(byAug)) {
        expect(items.length).toBeLessThanOrEqual(4);
        for (const it of items) expect(it.share - it.usual).toBeGreaterThanOrEqual(SHIFT_POINTS);
      }
    }
    expect(champions).toBeGreaterThan(champList().length / 2);
  });

  it("leaves out components and items the augment hands out itself", () => {
    // Wooglet's Witchcap (1156) gives a Needlessly Large Rod (1058); Tiamat (3077) is a component.
    for (const { id } of champList()) {
      const byAug = augmentRealItems(id);
      expect(byAug[1156]?.some((it) => it.id === 1058) ?? false).toBe(false);
      expect(Object.values(byAug).some((items) => items.some((it) => it.id === 3077))).toBe(false);
    }
  });
});
