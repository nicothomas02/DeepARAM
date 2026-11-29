import { describe, expect, test } from "vitest";
import { bestMates, bestPairs, MIN_PAIR_PICK } from "@/lib/duo-pick";
import { duoRows, matesOf } from "@/lib/duos";

describe("bestPairs", () => {
  test("keeps the best pair whose champions are both still free", () => {
    const rows = [
      { a: "A", b: "B", delta: 0.03 },
      { a: "A", b: "C", delta: 0.02 },
      { a: "C", b: "D", delta: 0.01 },
      { a: "E", b: "B", delta: 0.005 },
    ];
    expect(bestPairs(rows).map((r) => r.a + r.b)).toEqual(["AB", "CD"]);
    expect(bestPairs(rows, 1)).toHaveLength(1);
  });

  test("each champion shows up once on the live Duos list", () => {
    const best = bestPairs(duoRows());
    const seen = best.flatMap((r) => [r.a, r.b]);
    expect(new Set(seen).size).toBe(seen.length);
    for (let i = 1; i < best.length; i++) expect(best[i].delta).toBeLessThanOrEqual(best[i - 1].delta);
    console.log(best.slice(0, 5).map((r) => `${r.a}+${r.b} ${(r.delta * 100).toFixed(1)}`).join(", "), best.length);
  });
});

describe("bestMates", () => {
  const rows = [
    { a: "A", b: "B", delta: 0.03, pick_rate: 0.02, pick_rate_b: 0.02, games: 100, why: "" },
    { a: "A", b: "C", delta: 0.02, pick_rate: 0.02, pick_rate_b: 0.001, games: 100, why: "" },
    { a: "D", b: "C", delta: 0.01, pick_rate: 0.02, pick_rate_b: 0.02, games: 100, why: "" },
    { a: "D", b: "B", delta: 0.04, pick_rate: 0.002, pick_rate_b: 0.02, games: 100, why: "" },
  ];

  test("every champion gets a row with its best teammates, best first, rows by their best", () => {
    const out = bestMates(rows, 2);
    const byC = Object.fromEntries(out.map((r) => [r.c, r.mates.map((m) => m.id)]));
    // B keeps D (its partner in 2% of B's games) although D rarely has B.
    expect(byC.B).toEqual(["D", "A"]);
    expect(byC.A).toEqual(["B", "C"]);
    // C has A in only 0.1% of its games, so A isn't C's teammate.
    expect(byC.C).toEqual(["D"]);
    expect(byC.D).toEqual(["C"]);
    for (let i = 1; i < out.length; i++) expect(out[i].delta).toBeLessThanOrEqual(out[i - 1].delta);
    for (const r of out) for (let i = 1; i < r.mates.length; i++) expect(r.mates[i].delta).toBeLessThanOrEqual(r.mates[i - 1].delta);
  });

  test("the live list gives almost every champion a row, matching its champion page's first teammates", () => {
    const out = bestMates(duoRows());
    const champs = new Set(duoRows().flatMap((r) => [r.a, r.b]));
    expect(out.length).toBeGreaterThan(champs.size * 0.95);
    for (const r of out.slice(0, 20)) expect(r.mates.map((m) => m.id)).toEqual(matesOf(r.c).filter((m) => m.pickRate >= MIN_PAIR_PICK).slice(0, 3).map((m) => m.id));
    console.log(out.slice(0, 3).map((r) => `${r.c}: ${r.mates.map((m) => `${m.id} ${(m.delta * 100).toFixed(1)}`).join(", ")}`).join(" | "), out.length, champs.size);
  });
});
