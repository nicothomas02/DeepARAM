import { describe, expect, it } from "vitest";
import { cleanHistoryGame } from "@/lib/match-history";

// The owner's saved games (lib/match-history.ts): the player's own stats, teammates' Riot IDs and a few stats,
// and nothing of the other team but champions.
const game = {
  gameId: 7123456789,
  gameCreation: 1760000000000,
  gameDuration: 1100,
  queueId: 2400,
  gameVersion: "16.20.715.1234",
  participants: [
    { participantId: 1, teamId: 100, championId: 103, puuid: "me", championName: "Ahri", riotIdGameName: "Nico", riotIdTagline: "NA1",
      stats: { win: true, kills: 12, deaths: 3, assists: 20, totalDamageDealtToChampions: 51000, playerAugment1: 1001, item0: 3089, visionScore: 99 } },
    { participantId: 2, teamId: 100, championId: 1, puuid: "someone", riotIdGameName: "Other", riotIdTagline: "EUW", stats: { kills: 4, goldEarned: 5 } },
    { participantId: 6, teamId: 200, championId: 22, puuid: "enemy", riotIdGameName: "Enemy", stats: { kills: 9 } },
  ],
  killMap: [[60, 100, 200, 1, 6]],
  extra: "dropped",
};

describe("cleanHistoryGame", () => {
  it("keeps the player's own stats, teammates' names and a few stats, and only champions for the other team", () => {
    const g = cleanHistoryGame(game)!;
    expect(g.gameId).toBe(7123456789);
    const [me, mate, enemy] = g.participants as Record<string, unknown>[];
    expect(me).toMatchObject({ puuid: "me", championName: "Ahri", riotIdGameName: "Nico" });
    expect((me.stats as Record<string, unknown>).kills).toBe(12);
    expect((me.stats as Record<string, unknown>).visionScore).toBeUndefined();
    expect(mate).toEqual({ participantId: 2, teamId: 100, championId: 1, riotIdGameName: "Other", riotIdTagline: "EUW",
      stats: { kills: 4, deaths: 0, assists: 0, totalDamageDealtToChampions: 0 } });
    expect(enemy).toEqual({ participantId: 6, teamId: 200, championId: 22 });
    expect(JSON.stringify(g)).not.toContain("someone");
    expect(g.killMap).toEqual([[60, 100, 200, 1, 6]]);
    expect(JSON.stringify(g)).not.toContain("dropped");
  });

  it.each([
    [{ ...game, gameId: 0 }],
    [{ ...game, gameVersion: "<b>" }],
    [{ ...game, participants: game.participants.map((p) => ({ ...p, puuid: "x" })) }],
    [null],
  ])("refuses a game that isn't one of the player's", (g) => expect(cleanHistoryGame(g)).toBeNull());

  it("keeps year-in-review stats and spells only when sent", () => {
    const sent = cleanHistoryGame({
      ...game,
      participants: [{ ...game.participants[0], spells: [4, 32, 99], stats: { ...game.participants[0].stats, tripleKills: 2, goldEarned: 18000, gameEndedInSurrender: true } }, ...game.participants.slice(1)],
    })!;
    const me = sent.participants[0] as Record<string, Record<string, unknown> | unknown>;
    expect(me.spells).toEqual([4, 32]);
    expect(me.stats).toMatchObject({ tripleKills: 2, goldEarned: 18000, gameEndedInSurrender: true });
    const old = cleanHistoryGame(game)!.participants[0] as Record<string, Record<string, unknown>>;
    expect(old.spells).toBeUndefined();
    expect(old.stats.tripleKills).toBeUndefined();
    expect(old.stats.gameEndedInSurrender).toBeUndefined();
  });

  it("keeps the champion select choices only when they hold the champion played", () => {
    expect(cleanHistoryGame({ ...game, choice: [103, 22, 22, "x", 9] })!.choice).toEqual([103, 22, 9]);
    expect(cleanHistoryGame({ ...game, choice: [22, 9] })!.choice).toBeUndefined();
    expect(cleanHistoryGame(game)!.choice).toBeUndefined();
  });

  it("strips markup from names", () => {
    const g = cleanHistoryGame({ ...game, participants: [{ ...game.participants[0], riotIdGameName: "<img src=x>Nico" }] })!;
    expect((g.participants[0] as Record<string, unknown>).riotIdGameName).toBe("img src=xNico");
  });
});
