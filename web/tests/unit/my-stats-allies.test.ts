import { describe, expect, it } from "vitest";
import { allies, allyKey, allyStats, augmentPairs, augmentsTaken, badges, byDay, byMonth, lobbyChamps, playstyle, champsFaced, currentStreak, trends, byPatch, deathFacts, funFacts, gameDetail, inSet, mateFun, recap, records, setsPlayed, teamMakeup, type HistoryGame } from "@/lib/my-stats";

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

describe("set recaps", () => {
  const g = (gameId: number, version: string, win: boolean, champ: number, extra: Record<string, number> = {}): HistoryGame =>
    ({
      gameId,
      gameCreation: gameId * 1000,
      gameDuration: 1800,
      gameVersion: version,
      participants: [{ puuid: "me", championId: champ, teamId: 100, stats: { win, kills: 10, deaths: 2, assists: 8, totalDamageDealtToChampions: 1000 * gameId, ...extra } }],
    }) as unknown as HistoryGame;
  const games = [g(1, "16.15.1", true, 1), g(2, "16.21.3", true, 2, { pentaKills: 1, playerAugment1: 77 }), g(3, "16.24.1", true, 2, { playerAugment1: 77 }), g(4, "16.24.1", false, 3)];

  it("lists sets played, newest first, and filters by set", () => {
    expect(setsPlayed(games, "me")).toEqual([{ name: "Set 3", n: 3 }, { name: "Set 2", n: 1 }]);
    expect(inSet(games, "Set 2").map((x) => x.gameId)).toEqual([1]);
    expect(inSet(games, null)).toHaveLength(4);
  });

  it("sums a span up", () => {
    const r = recap(inSet(games, "Set 3"), "me")!;
    expect([r.games, r.wins, r.hours, r.pentas, r.streak]).toEqual([3, 2, 1.5, 1, 2]);
    expect(r.champions[0].id).toBe(2);
    expect(r.augment).toEqual({ id: 77, n: 2, w: 2 });
    expect(r.topDamage.damage).toBe(4000);
  });
});

describe("fun stats", () => {
  const P = (id: number, team: number, champ: number, extra: Record<string, unknown> = {}) => ({ participantId: id, teamId: team, championId: champ, ...extra });
  const game = (n: number, win: boolean, killMap: number[][], my: Record<string, number> = {}, mate: Record<string, number> = {}): HistoryGame =>
    ({
      gameId: n,
      gameCreation: Date.UTC(2026, 11, 1, 20) + n * 40 * 60 * 1000,
      gameDuration: 1200,
      gameVersion: "16.24.1",
      killMap,
      participants: [
        P(1, 100, 7, { puuid: "me", stats: { win, kills: 5, deaths: 1, assists: 5, totalDamageDealtToChampions: 20000, ...my } }),
        P(2, 100, 8, { riotIdGameName: "Pal", riotIdTagline: "NA1", stats: { kills: 9, deaths: 1, assists: 1, totalDamageDealtToChampions: 30000, ...mate } }),
        P(6, 200, 9),
      ],
    }) as unknown as HistoryGame;
  // You get first blood, die to 6, pal kills 6 within 10 s, you kill 6 again within 90 s.
  const map = [[30, 0, 0, 1, 6], [100, 0, 0, 6, 1], [105, 0, 0, 2, 6], [150, 0, 0, 1, 6]];
  const games = Array.from({ length: 12 }, (_, i) => game(i + 1, i % 3 !== 0, map, i === 4 ? { kills: 30, deaths: 0, pentaKills: 1 } : {}));

  it("finds records and badges", () => {
    const r = records(games, "me");
    expect(r.find((x) => x.label === "Most kills")!.value).toBe(30);
    expect(r.find((x) => x.label === "Fastest win")!.value).toBe(1200);
    const b = badges(games, "me");
    expect(b.find((x) => x.name === "Pentakill")!.done).toBe(true);
    expect(b.find((x) => x.name === "Regular")).toMatchObject({ have: 12, need: 100, done: false });
  });

  it("reads fun facts from the kill list", () => {
    const f = funFacts(games, "me")!;
    expect([f.firstBlood, f.firstDeath, f.revenge, f.firstDeathAt]).toEqual([1, 0, 1, 100]);
    expect(f.loyal.n).toBe(12);
    expect(f.sessions).toBe(1);
  });

  it("finds big comebacks, throws, the tilt check, the fastest triple and clutch kills", () => {
    const P = (win: boolean) => [
      { puuid: "me", participantId: 1, teamId: 100, championId: 7, stats: { win, kills: 3, deaths: 5, assists: 0, totalDamageDealtToChampions: 1 } },
      { participantId: 2, teamId: 100, championId: 8 },
      { participantId: 6, teamId: 200, championId: 9 },
      { participantId: 7, teamId: 200, championId: 10 },
    ];
    const enemyKills = (from: number) => Array.from({ length: 5 }, (_, i) => [from + i, 0, 0, 6, i % 2 ? 1 : 2]);
    // won from 5 kills down, three kills within 104 s, 2 of them in the last 2 minutes
    const comeback = { gameId: 1, gameCreation: 0, gameDuration: 1200, killMap: [...enemyKills(100), [1000, 0, 0, 1, 6], [1100, 0, 0, 1, 7], [1104, 0, 0, 1, 6], [1150, 0, 0, 0, 7]], participants: P(true) };
    // lost from 5 kills up (kills with no champion credit still count by who died), 30 min later
    const thrown = { gameId: 2, gameCreation: 1_800_000, gameDuration: 1200, killMap: [...Array.from({ length: 5 }, (_, i) => [100 + i, 0, 0, 0, 6]), ...enemyKills(500).map((k) => [k[0] + 400, ...k.slice(1)])], participants: P(false) };
    // and lost again after that loss, same session
    const after = { gameId: 3, gameCreation: 3_600_000, gameDuration: 1200, killMap: [], participants: P(false) };
    const f = funFacts([comeback, thrown, after] as unknown as HistoryGame[], "me")!;
    expect(f.bigComeback).toMatchObject({ n: 1, wins: 1 });
    expect(f.throws).toMatchObject({ n: 1, losses: 1 });
    expect(f.tilt).toMatchObject({ afterLoss: { n: 1, rate: 0 }, afterWin: { n: 1, rate: 0 } });
    expect(f.fastestTriple).toEqual({ secs: 104, championId: 7 });
    expect(f.clutch).toMatchObject({ kills: 2 });
    expect(f.clutch!.rate).toBeCloseTo(2 / 3);
  });

  it("names the teammate who carries and guards you", () => {
    const m = mateFun(games, "me")!;
    expect(m.outDamages!.name).toBe("Pal#NA1");
    expect(m.bodyguard!.guard).toBe(1);
    expect(m.lucky!.w).toBe(8);
  });
});

describe("one game", () => {
  it("lays out both teams and every kill", () => {
    const g = {
      gameId: 9,
      gameCreation: 1,
      gameDuration: 900,
      gameVersion: "16.24.1",
      killMap: [[60, 100, 200, 1, 6], [70, 0, 0, 6, 2], [80, 0, 0, 6, 1]],
      participants: [
        { puuid: "me", participantId: 1, teamId: 100, championId: 7, stats: { win: true, kills: 1, deaths: 1, assists: 0, totalDamageDealtToChampions: 5, playerAugment1: 42, item0: 3031 } },
        { participantId: 2, teamId: 100, championId: 8, riotIdGameName: "Pal", riotIdTagline: "NA1", stats: { kills: 0, deaths: 1, assists: 1, totalDamageDealtToChampions: 9 } },
        { participantId: 6, teamId: 200, championId: 9 },
      ],
    } as unknown as HistoryGame;
    const d = gameDetail([g], "me", 9)!;
    expect(d.augments).toEqual([42]);
    expect(d.allies.map((x) => [x.me, x.key])).toEqual([[true, null], [false, "pal#na1"]]);
    expect(d.enemies[0]).toMatchObject({ championId: 9, kills: 2, deaths: 1 });
    expect(d.kills.map((k) => [k.ours, k.mine, k.died])).toEqual([[true, true, false], [false, false, false], [false, false, true]]);
    expect(gameDetail([g], "me", 10)).toBeNull();
  });
});

describe("trends", () => {
  const at = (day: number, hour: number) => new Date(2026, 10, day, hour).getTime();
  const g = (when: number, win: boolean, champ = 1, dur = 1000, augs: number[] = []): HistoryGame =>
    ({
      gameCreation: when,
      gameDuration: dur,
      participants: [
        { puuid: "me", championId: champ, teamId: 100, stats: { win, kills: 5, deaths: 2, assists: 5, totalDamageDealtToChampions: 300, ...Object.fromEntries(augs.map((a, i) => [`playerAugment${i + 1}`, a])) } },
        { championId: 50, teamId: 100, stats: { kills: 5, deaths: 2, assists: 1, totalDamageDealtToChampions: 700 } },
        { championId: 60, teamId: 200 },
      ],
    }) as unknown as HistoryGame;
  // Two games back to back on Nov 2 (a Monday is Nov 2, 2026), then one a day later.
  const games = [g(at(2, 20), true, 1, 1000, [7, 8]), g(at(2, 20) + 20 * 60 * 1000, false, 1, 1000, [7, 8]), g(at(3, 9), true, 2, 1500, [7])];

  it("splits win rate by session, length and share", () => {
    const tr = trends(games, "me");
    expect(tr.sessions).toBe(2);
    expect(tr.session.map((b) => b.n)).toEqual([2, 1, 0, 0, 0]);
    expect(tr.after.find((b) => b.label === "After a win")!.n).toBe(1);
    expect(tr.length.map((b) => b.n)).toEqual([0, 2, 0, 0, 1]);
    expect(tr.damageShare.find((b) => b.label === "30% or more")!.n).toBe(3);
    expect(byMonth(games, "me")).toEqual([{ key: "2026-11", label: "2026-11", n: 3, w: 2 }]);
  });

  it("lists champions faced, augments, pairs and the current streak", () => {
    expect(champsFaced(games, "me", "enemy").map((r) => [r.id, r.n])).toEqual([[60, 3]]);
    expect(champsFaced(games, "me", "ally").map((r) => [r.id, r.n])).toEqual([[50, 3]]);
    expect(augmentsTaken(games, "me").find((a) => a.id === 7)).toMatchObject({ n: 3, w: 2, champs: [1, 2] });
    expect(augmentPairs(games, "me", 2).map((p) => [p.a, p.b, p.n])).toEqual([[7, 8, 2]]);
    expect(currentStreak(games, "me")).toEqual({ win: true, n: 1 });
  });
});

describe("visuals", () => {
  const g = (day: number, win: boolean, champ: number, kills: number): HistoryGame =>
    ({
      gameCreation: new Date(2026, 10, day, 20).getTime(),
      gameDuration: 600,
      participants: [
        { puuid: "me", championId: champ, teamId: 100, stats: { win, kills, deaths: 2, assists: 4, totalDamageDealtToChampions: 1000, totalDamageTaken: 1000, totalHeal: 100 } },
        { championId: 50, teamId: 100 },
        { championId: 60, teamId: 200 },
      ],
    }) as unknown as HistoryGame;
  const games = [g(1, true, 1, 10), g(1, false, 1, 10), g(1, true, 1, 10), g(2, true, 2, 2), g(3, false, 2, 2), g(4, false, 2, 2)];

  it("counts games per day", () => {
    expect(byDay(games, "me").get("2026-11-01")).toEqual({ n: 3, w: 2 });
  });

  it("compares a champion with your average", () => {
    const p = playstyle(games, "me", 1)!;
    expect(p.find((a) => a.label === "Kills")!.value).toBeCloseTo(10 / 6);
    expect(p.find((a) => a.label === "Damage")!.value).toBeCloseTo(1);
    expect(playstyle(games, "me", 3)).toBeNull();
  });

  it("counts every champion in your games and how its team did", () => {
    const l = lobbyChamps(games, "me");
    expect(l.find((r) => r.id === 50)).toMatchObject({ n: 6, w: 3, seen: 1 });
    expect(l.find((r) => r.id === 60)).toMatchObject({ n: 6, w: 3 });
  });
});
