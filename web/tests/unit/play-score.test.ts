import { describe, expect, it } from "vitest";
import model from "@/data/personal-play.json";
import { blendedScores, type MyStats } from "@/lib/my-stats";
import { buildOf, playScore } from "@/lib/play-score";

const ap = Object.entries((model as { items: Record<string, string> }).items).filter(([, k]) => k === "ap").map(([id]) => Number(id));
const stats = (o: Partial<MyStats>): MyStats => ({
  win: true, kills: 8, deaths: 6, assists: 20, totalDamageDealtToChampions: 60000, totalDamageTaken: 30000, totalHeal: 5000,
  item0: ap[0], item1: ap[1], item2: ap[2], ...o,
});

describe("play score (personal DeepScore's in-game stats)", () => {
  it("reads the build from the finished items", () => {
    expect(buildOf(stats({}))).toBe("ap");
    expect(buildOf({ item0: 0 })).toBeNull();
  });
  it("is higher with more takedowns and fewer deaths on the same champion and build, and skips short games", () => {
    const good = playScore(1, stats({ kills: 15, assists: 30, deaths: 3 }), 1200)!;
    const bad = playScore(1, stats({ kills: 2, assists: 8, deaths: 14 }), 1200)!;
    expect(good).toBeGreaterThan(bad);
    expect(playScore(1, stats({}), 200)).toBeNull();
    expect(playScore(1, stats({ totalDamageTaken: undefined }), 1200)).toBeNull();
  });
  it("blends play into the champion DeepScore but keeps the win-rate edge", () => {
    const rows = [
      { n: 20, w: 10, play: 10, pn: 20 },
      { n: 20, w: 10, play: -10, pn: 20 },
      { n: 20, w: 12, play: 0, pn: 20 },
    ];
    const s = blendedScores(rows, 32 / 60);
    expect(s[0].deepScore).toBeGreaterThan(s[1].deepScore);
    expect(s[0].edge).toBe(s[1].edge);
    // no play scores: same as wins alone
    const plain = blendedScores(rows.map((r) => ({ ...r, play: 0, pn: 0 })), 32 / 60);
    expect(plain[2].deepScore).toBeGreaterThan(plain[0].deepScore);
  });
});
