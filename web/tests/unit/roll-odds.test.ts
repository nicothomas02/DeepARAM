// Roll odds (lib/roll-odds.ts) and the augment page's "Good to know" (lib/augment-gotchas.ts).
import { describe, expect, it } from "vitest";
import { championRollOdds, offeredRounds } from "@/lib/roll-odds";
import { augmentGotchas } from "@/lib/augment-gotchas";
import { augmentPerf } from "@/lib/augment-flags";
import { augmentRounds } from "@/lib/augment-timing";

const BOUNCING_BEES = 3048;
const HAND_OF_BARON = 1389;
const DRAW_YOUR_SWORD = 1134;
const FLASHBANG = 1187;
const BEES = 3086;

describe("roll odds", () => {
  it("counts an augment only at the picks real players take it at", () => {
    if (!augmentRounds(BOUNCING_BEES).length) return; // no real rounds for the live patch yet
    expect(offeredRounds(BOUNCING_BEES)).toEqual([1, 2]);
    expect(offeredRounds(HAND_OF_BARON)).toEqual([3, 4]);
    expect(offeredRounds(-1)).toEqual([1, 2, 3, 4]);
  });

  it("gives every pool augment a chance, more with rerolls, and never under how often players take it by much", () => {
    const odds = championRollOdds("Yasuo");
    expect(odds.size).toBeGreaterThan(50);
    const perf = augmentPerf("Yasuo");
    for (const [id, o] of odds) {
      expect(o.plain).toBeGreaterThan(0);
      expect(o.rerolls).toBeGreaterThanOrEqual(o.plain);
      expect(o.rerolls).toBeLessThanOrEqual(1);
      // Taken can't be (much) more often than offered: the model leaves out offer weights, so allow 1.5x.
      const p = perf.get(id);
      if (p) expect(p.share).toBeLessThanOrEqual(o.rerolls * 1.5);
    }
  });
});

describe("good to know", () => {
  it("says Draw Your Sword stops after Runaan's Hurricane and Flashbang needs Flashy", () => {
    const dys = augmentGotchas(DRAW_YOUR_SWORD).find((g) => g.kind === "blocked");
    expect(dys && dys.kind === "blocked" && dys.items[0].name).toMatch(/Runaan/);
    const fb = augmentGotchas(FLASHBANG).find((g) => g.kind === "requires");
    expect(fb && fb.kind === "requires" && fb.names).toContain("Flashy");
  });

  it("lists players' claims with the verdict only", () => {
    const m = augmentGotchas(BEES).find((g) => g.kind === "myth");
    expect(m).toBeDefined();
    expect(["real", "small", "myth", "unclear"]).toContain(m?.kind === "myth" ? m.verdict : "");
    expect(Object.keys(m!)).not.toContain("points");
  });
});
