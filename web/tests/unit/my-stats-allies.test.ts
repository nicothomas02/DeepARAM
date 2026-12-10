import { describe, expect, it } from "vitest";
import { allies, allyKey, allyStats, type HistoryGame } from "@/lib/my-stats";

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
