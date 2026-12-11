import { describe, expect, it } from "vitest";
import model from "@/data/personal-play.json";
import { blendedScores, scoreTrends, type HistoryGame, type MyStats } from "@/lib/my-stats";
import { buildOf, playParts, playScore } from "@/lib/play-score";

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
  it("splits a game into results and role-leaning contribution against the champion's usual", () => {
    const good = playParts(1, stats({ kills: 15, assists: 30, deaths: 3 }), 1200)!;
    const bad = playParts(1, stats({ kills: 2, assists: 8, deaths: 14 }), 1200)!;
    expect(good.results[0]).toBeGreaterThan(bad.results[0]);
    expect(good.results[1]).toBeGreaterThan(bad.results[1]);
    const heals = playParts(1, stats({ totalHeal: 40000 }), 1200)!;
    expect(heals.contribution[2]).toBeGreaterThan(playParts(1, stats({}), 1200)!.contribution[2]);
    expect(playParts(1, stats({}), 200)).toBeNull();
  });
  it("weighs win rate, results and contribution evenly and keeps the win-rate edge", () => {
    const row = (w: number, res: number[], con: number[]) => ({ n: 20, w, pn: 20, res, con });
    const rows = [row(10, [10, 10], [0, 0, 0]), row(10, [0, 0], [0, 0, 0]), row(12, [0, 0], [0, 0, 0]), row(10, [0, 0], [10, 10, 10])];
    const s = blendedScores(rows, 32 / 60);
    expect(s[0].deepScore).toBeGreaterThan(s[1].deepScore);
    expect(s[0].edge).toBe(s[1].edge);
    // no single huge part runs away: results alone and contribution alone land level when each is the same outlier
    expect(Math.abs(s[0].deepScore - s[3].deepScore)).toBeLessThan(1);
    // no comparable games: same as wins alone
    const plain = blendedScores(rows.map((r) => ({ ...r, pn: 0 })), 32 / 60);
    expect(plain[2].deepScore).toBeGreaterThan(plain[0].deepScore);
  });
  it("doesn't let one or two big games put a rarely played champion above a steady one", () => {
    const avg = { n: 30, w: 16, pn: 30, res: [0, 0], con: [0, 0, 0] };
    const rows = [
      { n: 40, w: 22, pn: 40, res: [10, 8], con: [6, 3, 4] }, // steady: a quarter spread better every game
      { n: 1, w: 1, pn: 1, res: [3, 3], con: [3, 3, 3] }, // one huge game
      ...Array.from({ length: 6 }, () => avg),
    ];
    const s = blendedScores(rows, 0.53);
    expect(s[0].deepScore).toBeGreaterThan(s[1].deepScore);
  });
  it("marks a champion's score trend in the newest set only when it's beyond noise", () => {
    let id = 0;
    const game = (championId: number, version: string, o: Partial<MyStats>): HistoryGame =>
      ({ gameId: ++id, gameCreation: id * 3_600_000, gameDuration: 1200, gameVersion: version, participants: [{ puuid: "me", championId, teamId: 100, stats: stats(o) }] }) as unknown as HistoryGame;
    const games: HistoryGame[] = [];
    for (let i = 0; i < 12; i++) {
      // champion 1: mediocre before, far better this set; champion 2: the same both times
      games.push(game(1, "16.10.1", { win: i % 3 === 0, kills: 4 + (i % 3), deaths: 9 }));
      games.push(game(2, "16.10.1", { win: i % 2 === 0, kills: 8 + (i % 3) }));
    }
    for (let i = 0; i < 8; i++) {
      games.push(game(1, "16.22.1", { win: i % 4 !== 0, kills: 15 + (i % 3), deaths: 3 }));
      games.push(game(2, "16.22.1", { win: i % 2 === 0, kills: 8 + (i % 3) }));
    }
    const t = scoreTrends(games, "me");
    expect(t.get(1)).toMatchObject({ dir: "up", recent: 8, before: 12 });
    expect(t.has(2)).toBe(false);
    // too few games on one side: no arrow
    expect(scoreTrends(games.filter((g) => !(g.participants[0].championId === 1 && g.gameVersion === "16.22.1")).concat(games.filter((g) => g.participants[0].championId === 1 && g.gameVersion === "16.22.1").slice(0, 4)), "me").has(1)).toBe(false);
  });
});
