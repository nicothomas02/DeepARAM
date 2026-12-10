import { describe, expect, it } from "vitest";
import { allies, allyKey, allyStats, byPatch, deathFacts, teamMakeup, type HistoryGame } from "@/lib/my-stats";

// Teammate stats on My Stats come only from the player's own saved games (lib/match-history.ts keeps teammates' Riot
// IDs and a few stats; the other team keeps champions only). Nothing is looked up about anyone.

let id = 0;
function game(win: boolean, mates: { name?: string; tag?: string; champ: number; team?: number; k?: number; d?: number; a?: number; dmg?: number }[], myChamp = 1): HistoryGame {
  id++;
  return {
    gameId: id,
    gameCreation: 1_700_000_000_000 + id * 3_600_000,
    gameDuration: 1200,
    participants: [
      { puuid: "me", championId: myChamp, teamId: 100, stats: { win, kills: 5, deaths: 5, assists: 10, totalDamageDealtToChampions: 20000 } } as HistoryGame["participants"][number],
      ...mates.map(
        (m) =>
          ({
            championId: m.champ,
            teamId: m.team ?? 100,
            riotIdGameName: m.name,
            riotIdTagline: m.tag,
            stats: { kills: m.k ?? 0, deaths: m.d ?? 1, assists: m.a ?? 0, totalDamageDealtToChampions: m.dmg ?? 0 },
          }) as unknown as HistoryGame["participants"][number],
      ),
    ],
  };
}

describe("teammates on My Stats", () => {
  const games = [
    game(true, [{ name: "Duo", tag: "NA1", champ: 10, k: 4, d: 2, a: 6, dmg: 30000 }, { name: "Once", tag: "EUW", champ: 11 }]),
    game(true, [{ name: "duo", tag: "na1", champ: 12, k: 2, d: 2, a: 2, dmg: 10000 }], 2),
    game(false, [{ name: "Duo", tag: "NA1", champ: 10, dmg: 1000 }, { name: "Enemy", tag: "X", champ: 13, team: 200 }]),
    game(false, [{ name: "Other", tag: "1", champ: 14 }, { name: "Other", tag: "1", champ: 14 }].slice(0, 1)),
    game(true, [{ name: "Other", tag: "1", champ: 15 }]),
  ];

  it("keys a Riot ID without case", () => {
    expect(allyKey("Duo", "NA1")).toBe("duo#na1");
    expect(allyKey("", "NA1")).toBeNull();
  });

  it("groups each teammate across games and leaves out one-offs and the other team", () => {
    const a = allies(games, "me")!;
    const duo = a.rows.find((r) => r.key === "duo#na1")!;
    expect(duo).toMatchObject({ n: 3, w: 2, champs: [10, 12] });
    expect(duo.name).toBe("Duo#NA1"); // the newest game's spelling
    expect(a.rows.map((r) => r.key).sort()).toEqual(["duo#na1", "other#1"]);
    expect(a.once).toBe(1); // "Once"; the enemy never counts
    expect(a.rows.every((r) => r.deepScore >= 0 && r.deepScore <= 100)).toBe(true);
  });

  it("sums one teammate's games together", () => {
    const s = allyStats(games, "me", "duo#na1")!;
    expect(s.games).toBe(3);
    expect(s.wins).toBe(2);
    expect(s.otherRate).toBe(0.5);
    expect(s.theirKills).toBe(2);
    expect(s.theirKda).toBeCloseTo(14 / 5);
    expect(s.list.map((g) => g.theirs)).toEqual([10, 12, 10]);
    expect(s.mine.map((c) => c.key).sort()).toEqual([1, 2]);
    expect(s.duos.find((d) => d.key === "1-10")).toMatchObject({ n: 2, w: 1 });
    expect(allyStats(games, "me", "nobody#0")).toBeNull();
  });
});

describe("byPatch, deathFacts and teamMakeup", () => {
  const P = (id: number, team: number, champ: number, puuid?: string) =>
    ({ participantId: id, teamId: team, championId: champ, puuid, stats: { win: team === 100, kills: 0, deaths: 0, assists: 0 } }) as unknown as HistoryGame["participants"][number];
  const game = (gameId: number, version: string, win: boolean, killMap: number[][], deaths = 1): HistoryGame =>
    ({
      gameId,
      gameCreation: gameId,
      gameDuration: 1200,
      queueId: 2400,
      gameVersion: version,
      killMap,
      participants: [
        { ...P(1, 100, 1, "me"), stats: { win, kills: 2, deaths, assists: 3, totalDamageDealtToChampions: 1000 } },
        P(2, 100, 2),
        P(6, 200, 3),
        P(7, 200, 4),
      ],
    }) as unknown as HistoryGame;
  const games = [
    // Died to champion 3 at 100 s, team traded at 105 s; then died to 4 at 300 s, untraded.
    game(1, "16.24.123", true, [[100, 0, 0, 6, 1], [105, 0, 0, 2, 6], [300, 0, 0, 7, 1]], 2),
    // Teammate 2 dies first at 50 s, then you at 55 s: same fight, you weren't first.
    game(2, "16.23.9", false, [[50, 0, 0, 6, 2], [55, 0, 0, 6, 1]]),
    game(3, "16.23.9", true, []),
  ];

  it("groups by patch, newest first", () => {
    const rows = byPatch(games, "me");
    expect(rows.map((r) => [r.patch, r.n, r.w])).toEqual([["16.24", 1, 1], ["16.23", 2, 1]]);
  });

  it("reads deaths from the kill list", () => {
    const f = deathFacts(games, "me");
    expect(f.withMap).toBe(3);
    expect(f.notTraded).toBeCloseTo(2 / 3);
    // Fights with 2+ kills that include your death: game 1's first (you died first) and game 2's (you didn't).
    expect(f.diedFirst).toBeCloseTo(1 / 2);
    const three = f.killers.find((k) => k.id === 3)!;
    expect([three.faced, three.kills]).toEqual([3, 2]);
  });

  it("splits the record by class on each team", () => {
    const m = teamMakeup(games, "me", (id) => (id === 2 ? "Tank" : id === 3 ? "Mage" : undefined))!;
    expect(m.allies.map((r) => [r.cls, r.n, r.w])).toEqual([["Tank", 3, 2]]);
    expect(m.enemies.map((r) => [r.cls, r.n, r.w])).toEqual([["Mage", 3, 2]]);
  });
});
