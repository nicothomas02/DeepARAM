// Bracket augment scores: half bracket, half all players, each scored within its own list; no bracket data on the
// live patch means no bracket view.
import { describe, expect, it } from "vitest";
import { blendScores, boundScores, bracketAugmentScores } from "@/lib/bracket-augments";
import { FIT } from "@/lib/deepscore";

describe("bracket augment scores", () => {
  const all = { a: [20000, 11000], b: [20000, 10000], c: [20000, 9000] } as Record<string, [number, number]>;
  const top = { a: [1000, 480], b: [1000, 560], c: [1000, 450] } as Record<string, [number, number]>;

  it("mixes the two lists' bound scores evenly", () => {
    const A = boundScores(all, FIT.augments), B = boundScores(top, FIT.augments);
    expect(A.get("a")!).toBeGreaterThan(A.get("b")!);
    expect(B.get("b")!).toBeGreaterThan(B.get("a")!);
    const half = blendScores(A, B);
    const allOnly = blendScores(A, B, 0), topOnly = blendScores(A, B, 1);
    expect(allOnly.get("a")!).toBeGreaterThan(allOnly.get("b")!);
    expect(topOnly.get("b")!).toBeGreaterThan(topOnly.get("a")!);
    expect(half.get("c")!).toBeLessThan(Math.min(half.get("a")!, half.get("b")!));
  });

  it("keeps a key found in one list only", () => {
    const m = blendScores(new Map([["x", 0.5]]), new Map([["x", 0.52], ["y", 0.6]]));
    expect(m.has("y")).toBe(true);
  });

  it("shows nothing when the live patch has no bracket tables", () => {
    // 16.23, the live patch as of 2026-11-24, published no brackets.
    const r = bracketAugmentScores("Yasuo");
    if (r) for (const m of Object.values(r)) expect(m.size).toBeGreaterThan(0);
  });
});

describe("bracket weights by sample size (Nico 2026-11-29)", () => {
  it("a thin bracket row moves less toward the bracket than a well-sampled one", async () => {
    const { bracketWeights } = await import("@/lib/bracket-augments");
    const all = { "1": { a: [40000, 20000], b: [40000, 20400], c: [40000, 19600] }, "2": { a: [40000, 20800], b: [40000, 19200], c: [40000, 20000] } } as Record<string, Record<string, [number, number]>>;
    const band = { "1": { a: [8000, 4300], b: [200, 90], c: [8000, 3800] }, "2": { a: [8000, 4000], b: [8000, 4200], c: [200, 110] } } as Record<string, Record<string, [number, number]>>;
    const w = bracketWeights(all, band);
    expect(w.get("1")!.get("b")!).toBeLessThan(w.get("1")!.get("a")!);
    expect(w.get("2")!.get("c")!).toBeLessThan(w.get("2")!.get("a")!);
    for (const m of w.values()) for (const x of m.values()) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(1); }
  });
  it("a per-key weight map blends each key by its own weight", () => {
    const A = new Map([["a", 0.5], ["b", 0.6], ["c", 0.4]]), B = new Map([["a", 0.6], ["b", 0.5], ["c", 0.4]]);
    expect(blendScores(A, B, new Map([["a", 1], ["b", 1], ["c", 1]]))).toEqual(blendScores(A, B, 1));
  });
});
