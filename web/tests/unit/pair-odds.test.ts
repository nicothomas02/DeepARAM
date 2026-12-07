import { describe, expect, it } from "vitest";
import { offerChance, pairChance, type AugmentRules } from "@/lib/pair-odds";

const rules: AugmentRules = { cards: 3, rerollsPerSlot: 1, odds: { Silver: { pool: 71 }, Gold: { pool: 94 }, Prismatic: { pool: 71 } } };
const stages = [
  { Silver: 0.1, Gold: 0.6, Prismatic: 0.3 },
  { Silver: 0.3, Gold: 0.45, Prismatic: 0.25 },
  { Silver: 0.3, Gold: 0.45, Prismatic: 0.25 },
  { Silver: 0.3, Gold: 0.4, Prismatic: 0.3 },
];

// Brute force over every outcome of the four selections.
function brute(qa: number[], qb: number[]): number {
  let total = 0;
  const n = qa.length;
  for (let m = 0; m < 4 ** n; m++) {
    let p = 1;
    const shown: [boolean, boolean][] = [];
    for (let s = 0; s < n; s++) {
      const o = Math.floor(m / 4 ** s) % 4;
      const a = (o & 1) === 1;
      const b = (o & 2) === 2;
      p *= (a ? qa[s] : 1 - qa[s]) * (b ? qb[s] : 1 - qb[s]);
      shown.push([a, b]);
    }
    const ok = shown.some(([a], i) => a && shown.some(([, b], j) => b && j !== i));
    if (ok) total += p;
  }
  return total;
}

describe("pairChance", () => {
  it("matches the offer rates in augment_rules.json", () => {
    expect(offerChance(rules, "Silver")).toBeCloseTo(0.0845, 3);
    expect(offerChance(rules, "Gold")).toBeCloseTo(0.0638, 3);
  });
  it("equals a brute-force count over every outcome", () => {
    for (const [a, b] of [["gold", "prismatic"], ["silver", "silver"], ["prismatic", "gold"]] as const) {
      const q = (r: string) => stages.map((s) => s[(r[0].toUpperCase() + r.slice(1)) as "Gold"] * offerChance(rules, (r[0].toUpperCase() + r.slice(1)) as "Gold"));
      expect(pairChance(a, b, rules, stages)).toBeCloseTo(brute(q(a), q(b)), 10);
    }
  });
  it("is small: a few percent for two gold augments", () => {
    const p = pairChance("gold", "gold", rules, stages);
    expect(p).toBeGreaterThan(0.005);
    expect(p).toBeLessThan(0.05);
  });
});

describe("pairChance with the champion's pool", () => {
  it("rises when the champion's pool of that rarity is smaller", () => {
    expect(pairChance("gold", "gold", rules, stages, { Gold: 47 })).toBeGreaterThan(pairChance("gold", "gold", rules, stages));
  });
});
