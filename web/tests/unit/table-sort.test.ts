import { describe, expect, it } from "vitest";
import { compareRows } from "@/lib/table-sort";
import { championStats, personalScores, summary, type HistoryGame } from "@/lib/my-stats";

describe("table tiebreaks", () => {
  const rows = [
    { name: "a", ds: 50, games: 3, wr: 0.5 },
    { name: "b", ds: 60, games: 3, wr: 0.5 },
    { name: "c", ds: 60, games: 9, wr: 0.4 },
    { name: "d", ds: null, games: 9, wr: 0.5 },
  ];
  const order = (key: string, desc: boolean, natural = true) =>
    [...rows].sort((a, b) => compareRows(a, b, key, desc, ["ds", "games", "wr"], natural)).map((r) => r.name).join("");

  it("breaks ties left to right through the other number columns", () => {
    expect(order("ds", true)).toBe("cbad"); // c and b tie on DeepScore: more games first; missing stays last
    expect(order("games", true)).toBe("cdba"); // 9-game tie: DeepScore (d has none, so last of the two); 3-game tie: DeepScore
    expect(order("wr", true)).toBe("badc"); // 0.5 three ways: DeepScore, missing last among them
  });

  it("reads tiebreaks the other way round once the chosen column is flipped", () => {
    expect(order("games", false, false)).toBe("abcd");
  });

  it("keeps the incoming order when nothing breaks the tie", () => {
    const same = [{ n: "x", v: 1 }, { n: "y", v: 1 }];
    expect([...same].sort((a, b) => compareRows(a, b, "v", true, ["v"])).map((r) => r.n)).toEqual(["x", "y"]);
  });
});

// Mock games only: no real account data.
const game = (t: number, champ: number, win: boolean, extra: Record<string, number> = {}): HistoryGame => ({
  gameId: t,
  gameCreation: t,
  gameDuration: 1000,
  participants: [
    { puuid: "me", championId: champ, stats: { win, kills: 5, deaths: 5, assists: 10, totalDamageDealtToChampions: 20000, ...extra } },
    { championId: 999 },
  ],
});

describe("My Stats", () => {
  const games = [
    ...Array.from({ length: 20 }, (_, i) => game(i, 1, i < 14, { playerAugment1: 7, item0: 3031, item1: 1001 })),
    game(100, 2, true),
    game(101, 2, true),
    ...Array.from({ length: 10 }, (_, i) => game(200 + i, 3, i < 3)),
  ];
  const alias = (id: number) => ({ 1: "Annie", 2: "Ahri", 3: "Zed" })[id];

  it("trusts picks with few games less", () => {
    const [many, few] = personalScores([{ n: 20, w: 14 }, { n: 2, w: 2 }], 0.6);
    expect(many.deepScore).toBeGreaterThan(few.deepScore);
  });

  it("scores every champion against the player's others", () => {
    const s = summary(games, "me", alias)!;
    expect(s.games).toBe(32);
    const by = Object.fromEntries(s.champions.map((c) => [c.alias, c.deepScore]));
    expect(by.Annie).toBeGreaterThan(by.Ahri);
    expect(by.Ahri).toBeGreaterThan(by.Zed);
  });

  it("opens one champion's games, augments and finished items", () => {
    const c = championStats(games, "me", 1, (id) => id === 3031)!;
    expect(c.games).toBe(20);
    expect(c.wins).toBe(14);
    expect(c.rank).toBe(1);
    expect(c.augments).toEqual([expect.objectContaining({ id: 7, n: 20, w: 14 })]);
    expect(c.items.map((i) => i.id)).toEqual([3031]);
    expect(c.list[0].id).toBe(19);
    expect(championStats(games, "me", 4, () => true)).toBeNull();
  });
});
