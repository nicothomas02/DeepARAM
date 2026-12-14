import { describe, expect, it } from "vitest";
import { COMPARE_MIN, compareLines, compareTable, type SharedGame, type SharedPlayer } from "@/lib/shared-games";

const player = (team: number, champ: number, k: number, d: number, a: number, dmg: number, taken: number): SharedPlayer => ({
  team, champ, win: team === 100, k, d, a, dmg, taken, heal: 0, gold: 0, cs: 0, level: 18, multi: [], spree: 0,
  augs: [], items: [], spells: [], styles: [], perks: [],
});
const game = (players: SharedPlayer[], duration = 1200): SharedGame => ({ patch: "16.24", queue: 2400, played: "2026-12-14", duration, teams: [], players });

describe("shared games: how you compare", () => {
  it("measures each player as shares of their own team, like the app's own trends", () => {
    const lines = compareLines(game([player(100, 1, 6, 4, 2, 30000, 20000), player(100, 2, 4, 2, 5, 10000, 20000), player(200, 3, 9, 9, 9, 99999, 99999)]));
    expect(lines[0]).toEqual({ champ: 1, dmg: 0.75, taken: 0.5, kp: 0.8, d10: 2 });
    expect(lines[1].kp).toBe(0.9);
    // a lone player on a team is all of its damage
    expect(lines[2].dmg).toBe(1);
  });

  it("skips games too short to read and players whose team dealt nothing", () => {
    expect(compareLines(game([player(100, 1, 0, 0, 0, 10, 10)], 30))).toEqual([]);
    expect(compareLines(game([player(100, 1, 0, 0, 0, 0, 10)]))).toEqual([]);
  });

  it("gives quartiles only once a champion has enough players, and only a count before that", () => {
    const many = Array.from({ length: COMPARE_MIN }, (_, i) => ({ champ: 7, dmg: i / 100, taken: 0.2, kp: 0.5, d10: 1 }));
    const t = compareTable([...many, { champ: 8, dmg: 0.3, taken: 0.2, kp: 0.5, d10: 1 }]);
    expect(t[8]).toEqual({ n: 1 });
    const row = t[7] as { n: number; dmg: number[] };
    expect(row.n).toBe(COMPARE_MIN);
    expect(row.dmg[1]).toBe(0.07);
    expect(row.dmg[0]).toBeLessThan(row.dmg[2]);
  });
});
