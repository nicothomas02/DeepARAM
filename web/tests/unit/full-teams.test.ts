import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { fullTeams, popularFive, shapeRole, teamShapes } from "@/lib/teams";

// Full teams (lib/teams.ts): five champions per row, a champions-vs-synergy split between 0 and 1, and no win rate.
describe("fullTeams", () => {
  it("gives five-champion rows with a split between 0 and 1", () => {
    const { data } = fullTeams();
    for (const r of data) {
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

// Nico 2026-12-23: each team shape's Simulate button loads the most popular five champions that fit the shape: the
// five most picked (live pick rates) whose classes make exactly that shape, read the way team_shapes.py reads them.
describe("popularFive", () => {
  const tags = (JSON.parse(readFileSync(join(__dirname, "../../../champions/tags.json"), "utf8")) as {
    champions: Record<string, { classes?: string[]; subclasses?: string[] }>;
  }).champions;
  const shapeOf = (team: string[]) => {
    const roles = team.map((a) => shapeRole(tags[a]));
    return {
      frontline: Math.min(2, roles.filter((r) => r.front).length),
      marksman: roles.some((r) => r.marksman),
      controller: roles.some((r) => r.controller),
    };
  };
  it("gives every listed shape five different champions that make exactly that shape", () => {
    const { shapes } = teamShapes();
    expect(shapes.length).toBeGreaterThan(0);
    for (const s of shapes) {
      expect(s.popular, JSON.stringify(s)).toHaveLength(5);
      expect(new Set(s.popular).size).toBe(5);
      expect(shapeOf(s.popular)).toEqual({ frontline: s.frontline, marksman: s.marksman, controller: s.controller });
    }
  });
  const role = (front = false, marksman = false, controller = false) => ({ front, marksman, controller });
  const pool = [
    { alias: "M1", pick: 0.3, role: role(false, true) },
    { alias: "C1", pick: 0.25, role: role(false, false, true) },
    { alias: "D1", pick: 0.2, role: role() },
    { alias: "F1", pick: 0.18, role: role(true) },
    { alias: "D2", pick: 0.15, role: role() },
    { alias: "D3", pick: 0.12, role: role() },
    { alias: "FC", pick: 0.1, role: role(true, false, true) },
    { alias: "F2", pick: 0.05, role: role(true) },
    { alias: "D4", pick: 0.04, role: role() },
  ];
  it("takes the most picked champions that fit, keeping the frontline count exact", () => {
    expect(popularFive({ frontline: 1, marksman: true, controller: true }, pool)).toEqual(["M1", "C1", "D1", "F1", "D2"]);
    expect(popularFive({ frontline: 0, marksman: false, controller: false }, pool)).toEqual([]);
    expect(popularFive({ frontline: 0, marksman: true, controller: true }, pool)).toEqual(["M1", "C1", "D1", "D2", "D3"]);
    // Two or more frontliners: exactly two, and a frontline Controller counts as both, so it can't join C1 (one
    // Controller per team).
    expect(popularFive({ frontline: 2, marksman: false, controller: true }, pool)).toEqual(["C1", "D1", "F1", "D2", "F2"]);
  });
  // Nico 2026-12-23: the Simulate button could load three marksmen. Each class is capped at the shape's own count.
  it("never takes more than one Marksman or Controller, or more frontliners than the shape", () => {
    const stacked = [
      { alias: "M1", pick: 0.4, role: role(false, true) },
      { alias: "M2", pick: 0.35, role: role(false, true) },
      { alias: "M3", pick: 0.3, role: role(false, true) },
      { alias: "C1", pick: 0.28, role: role(false, false, true) },
      { alias: "C2", pick: 0.27, role: role(false, false, true) },
      { alias: "F1", pick: 0.26, role: role(true) },
      { alias: "F2", pick: 0.25, role: role(true) },
      { alias: "F3", pick: 0.24, role: role(true) },
      { alias: "D1", pick: 0.1, role: role() },
      { alias: "D2", pick: 0.09, role: role() },
      { alias: "D3", pick: 0.08, role: role() },
      { alias: "D4", pick: 0.07, role: role() },
    ];
    expect(popularFive({ frontline: 0, marksman: true, controller: false }, stacked)).toEqual(["M1", "D1", "D2", "D3", "D4"]);
    expect(popularFive({ frontline: 1, marksman: true, controller: true }, stacked)).toEqual(["M1", "C1", "F1", "D1", "D2"]);
    expect(popularFive({ frontline: 2, marksman: true, controller: true }, stacked)).toEqual(["M1", "C1", "F1", "F2", "D1"]);
  });
  it("loads no listed shape with two marksmen, two controllers or three frontliners", () => {
    for (const s of teamShapes().shapes) {
      const roles = s.popular.map((a) => shapeRole(tags[a]));
      expect(roles.filter((r) => r.marksman).length, s.popular.join()).toBe(+s.marksman);
      expect(roles.filter((r) => r.controller).length, s.popular.join()).toBe(+s.controller);
      expect(roles.filter((r) => r.front).length, s.popular.join()).toBe(s.frontline);
    }
  });
});
