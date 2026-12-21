// Bait and sleeper augments (lib/augment-flags.ts) and the owner's lift range (lib/owner-view.ts perfRange).
import { describe, expect, it } from "vitest";
import { augmentFlag, augmentFlags, augmentPerf, BAIT_SHARE, FLAG_POINTS, SLEEPER_MIN_GAMES, SLEEPER_SHARE } from "@/lib/augment-flags";
import { champList } from "@/lib/champions";
import { perfRange } from "@/lib/owner-view";

const p = (share: number, games: number, lift: number, half = 0.003) => ({ share, games, lift, low: lift - half, high: lift + half });

describe("bait and sleeper augments", () => {
  it("flags a popular pick whose whole range sits 2+ pts below the champion", () => {
    expect(augmentFlag(p(0.08, 200_000, -0.03))).toBe("bait");
    expect(augmentFlag(p(0.08, 200_000, -0.021, 0.003))).toBeUndefined(); // range reaches -1.8
    expect(augmentFlag(p(BAIT_SHARE - 0.001, 200_000, -0.05))).toBeUndefined(); // not popular enough
  });

  it("flags a rare pick whose whole range sits 2+ pts above, with enough games", () => {
    expect(augmentFlag(p(0.004, 5_000, 0.05))).toBe("sleeper");
    expect(augmentFlag(p(0.004, SLEEPER_MIN_GAMES - 1, 0.05))).toBeUndefined();
    expect(augmentFlag(p(SLEEPER_SHARE, 50_000, 0.05))).toBeUndefined(); // popular: not a sleeper
    expect(augmentFlag(p(0.004, 5_000, 0.022, 0.004))).toBeUndefined(); // range reaches +1.8
  });

  it("never flags the middle", () => {
    expect(augmentFlag(p(0.03, 100_000, 0))).toBeUndefined();
    expect(augmentFlag(undefined)).toBeUndefined();
  });

  it("flags augments on most champions of the live patch, each meeting its rule", () => {
    let flagged = 0;
    for (const { id } of champList()) {
      const perf = augmentPerf(id);
      const flags = augmentFlags(id);
      if (flags.size) flagged++;
      for (const [aug, f] of flags) {
        const x = perf.get(aug)!;
        if (f === "bait") expect(x.share >= BAIT_SHARE && x.high <= -FLAG_POINTS).toBe(true);
        else expect(x.share < SLEEPER_SHARE && x.low >= FLAG_POINTS).toBe(true);
        expect(aug >= 3170 && aug <= 3176).toBe(false); // Pentakill Empowers are left out
      }
    }
    expect(flagged).toBeGreaterThan(champList().length / 2);
  });
});

describe("owner lift range", () => {
  it("is the binomial 95% range of the win rate with the augment", () => {
    // Bouncing Bees on Yasuo, 16.24: 71.8% over 327,268 games, lift +12.95, range 12.80 to 13.11 in the source.
    const [lift, lo, hi] = perfRange([0.1295, 327_268], 0.5885);
    expect(lift).toBe(0.1295);
    expect(lo).toBeCloseTo(0.128, 3);
    expect(hi).toBeCloseTo(0.1311, 3);
  });
});
