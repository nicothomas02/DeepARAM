import { describe, expect, it } from "vitest";
import { fullTeams, teamShapes } from "@/lib/teams";

// Full teams (lib/teams.ts): five champions per row, a champions-vs-synergy split between 0 and 1, and no win rate.
describe("fullTeams", () => {
  it("gives five-champion rows with a split between 0 and 1", () => {
    const { data, frontline } = fullTeams();
    for (const r of [...data, ...frontline]) {
      expect(r.champions).toHaveLength(5);
      expect(r.fromChampions).toBeGreaterThanOrEqual(0);
      expect(r.fromChampions).toBeLessThanOrEqual(1);
      for (const a of r.champions) expect(r.english[a]).toBeTruthy();
      expect(r).not.toHaveProperty("projected_win_rate");
    }
  });
});

// Team shapes open best DeepScore first (Nico 2026-12-06: DeepScore, not popularity or raw win rate, is the default):
// a shape's win rate counts less when it has few games.
describe("teamShapes", () => {
  it("lists shapes best DeepScore first, each scored 0 to 100", () => {
    const { shapes } = teamShapes();
    for (const s of shapes) {
      expect(s.deepScore).toBeGreaterThanOrEqual(0);
      expect(s.deepScore).toBeLessThanOrEqual(100);
    }
    for (let i = 1; i < shapes.length; i++) expect(shapes[i - 1].deepScore).toBeGreaterThanOrEqual(shapes[i].deepScore);
  });
  it("trusts a shape with few games less than one with many at a similar win rate", () => {
    const { shapes } = teamShapes();
    if (shapes.length < 2) return;
    const byWin = [...shapes].sort((a, b) => b.winRate - a.winRate);
    // The order is not just the win rate order once the games behind each shape differ.
    const fewer = byWin.find((s, i) => i > 0 && s.games > byWin[i - 1].games * 2 && s.winRate > byWin[i - 1].winRate - 0.01);
    if (fewer) expect(shapes.indexOf(fewer)).toBeLessThan(shapes.indexOf(byWin[byWin.indexOf(fewer) - 1]));
  });
});
