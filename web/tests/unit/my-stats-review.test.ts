import { describe, expect, it } from "vitest";
import { castBoard, lifetime, records, type HistoryGame, type MyStats } from "@/lib/my-stats";

// Year-in-review totals and ability cast leaderboards (Nico 2026-12-17): only games the app saved with the newer
// stats count toward them, so older saves never read as zeros.

let id = 0;
function game(champ: number, win: boolean, extra: Partial<MyStats> = {}, spells?: number[]): HistoryGame {
  id++;
  return {
    gameId: id,
    gameCreation: 1_700_000_000_000 + id * 3_600_000,
    gameDuration: 600,
    participants: [{ puuid: "me", championId: champ, teamId: 100, ...(spells && { spells }), stats: { win, kills: 4, deaths: 2, assists: 8, totalDamageDealtToChampions: 10000, ...extra } }],
  };
}

const casts = (q: number, w: number, e: number, r: number) => ({ spell1Casts: q, spell2Casts: w, spell3Casts: e, spell4Casts: r, skillshotsHit: 10, skillshotsDodged: 3, totalPings: 2, totalTimeSpentDead: 30, summoner1Casts: 2, summoner2Casts: 1 });

describe("ability cast leaderboards", () => {
  it("counts only games with casts and ranks champions by casts per minute", () => {
    const games = [
      ...Array.from({ length: 5 }, () => game(1, true, casts(50, 20, 20, 10))), // 100 a 10-minute game
      ...Array.from({ length: 5 }, () => game(2, false, casts(100, 40, 40, 20))), // 200
      game(3, true, casts(500, 0, 0, 0)), // one game: below the 5-game floor
      game(1, true), // saved before casts were sent
    ];
    const c = castBoard(games, "me")!;
    expect(c.games).toBe(11);
    expect(c.keys).toEqual([50 * 5 + 100 * 5 + 500, 20 * 5 + 40 * 5, 20 * 5 + 40 * 5, 10 * 5 + 20 * 5]);
    expect(c.champions.map((r) => r.championId)).toEqual([2, 1]);
    expect(c.champions[0].perMin).toBeCloseTo(20);
    expect(c.champions[0].keys).toEqual([100, 40, 40, 20]);
    expect(c.champions[1].best).toBe(100);
    expect(c.pings).toBe(22);
    expect(c.dead).toBe(330);
    expect(c.summoners).toBe(33);
    expect(castBoard([game(1, true)], "me")).toBeNull();
  });

  it("adds cast and skillshot records", () => {
    const labels = records([game(1, true, casts(10, 10, 10, 10)), game(2, true)], "me").map((r) => r.label);
    expect(labels).toEqual(expect.arrayContaining(["Most ability casts", "Most skillshots hit", "Most skillshots dodged", "Most pings"]));
    expect(records([game(2, true)], "me").map((r) => r.label)).not.toContain("Most ability casts");
  });
});

describe("lifetime totals", () => {
  it("keeps the newer stats to the games that record them", () => {
    const l = lifetime(
      [
        game(1, true, { goldEarned: 10000, physicalDamageDealtToChampions: 6000, magicDamageDealtToChampions: 3000, trueDamageDealtToChampions: 1000, gameEndedInSurrender: true, gameEndedInEarlySurrender: false, doubleKills: 2 }, [4, 32]),
        game(1, false, {}, [4, 6]),
      ],
      "me",
    )!;
    expect(l.games).toBe(2);
    expect(l.known).toBe(1);
    expect(l.gold).toBe(10000);
    expect(l.multi[0]).toBe(2);
    expect(l.mix).toEqual({ physical: 0.6, magic: 0.3, true: 0.1 });
    expect(l.surrenders).toEqual({ games: 1, theyGaveUp: 1, youGaveUp: 0, early: 0 });
    expect(l.spells!.list[0]).toEqual({ id: 4, n: 2, w: 1 });
  });
});
