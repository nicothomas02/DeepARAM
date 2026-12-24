import { describe, expect, it } from "vitest";
import { canLead, fewPlayersSpell, leading, MIN_GAMES, SPELL_MIN_GAMES, spellOrder, starterLast } from "@/lib/card-score";

const row = (pickRate: number, games?: number, pooled?: number) => ({
  pickRate,
  winRate: 0.5,
  lift: 0,
  ...(games !== undefined ? { games } : {}),
  ...(pooled !== undefined ? { pooled: { winRate: 0.5, games: pooled, patches: 2 } } : {}),
});

describe("canLead (flat game minimum, Nico 2026-11-24)", () => {
  it("lets any row with MIN_GAMES real games lead, however rare next to the top row", () => {
    const rows = [row(0.9, 90000), row(0.01, MIN_GAMES), row(0.009, MIN_GAMES - 1)];
    const ok = canLead(rows, 0.05);
    expect(rows.map(ok)).toEqual([true, true, false]);
  });
  it("counts pooled games where earlier patches are pooled in", () => {
    const rows = [row(0.9, 90000), row(0.01, 300, 1500)];
    expect(rows.map(canLead(rows, 0.25))).toEqual([true, true]);
  });
  it("leaves only the most played row when none has MIN_GAMES", () => {
    const rows = [row(0.5, 400), row(0.3, 600), row(0.2, 100)];
    expect(rows.map(canLead(rows, 0.25))).toEqual([false, true, false]);
  });
  it("keeps the share rule for lists without real game counts", () => {
    const rows = [row(0.5), row(0.03), row(0.02)];
    expect(rows.map(canLead(rows, 0.05))).toEqual([true, true, false]);
    expect(leading(rows, 0.05)).toEqual([rows[0], rows[1], rows[2]]);
  });

  it("lets spell pairs lead from SPELL_MIN_GAMES (2,000 since the 2026-11-28 rerun; Nico chose 100 on 2026-11-24)", () => {
    expect(SPELL_MIN_GAMES).toBe(2000);
    const rows = [row(0.9, 90000), row(0.001, SPELL_MIN_GAMES), row(0.001, SPELL_MIN_GAMES - 1)];
    expect(rows.map(canLead(rows, 0.02, SPELL_MIN_GAMES))).toEqual([true, true, false]);
    // A spell pair under the item minimum never leads under the spell one either.
    const few = [row(0.9, 90000), row(0.001, MIN_GAMES - 1)];
    expect(few.map(canLead(few, 0.02, SPELL_MIN_GAMES))).toEqual([true, false]);
  });
});

describe("fewPlayersSpell", () => {
  const row = (ids: number[], pickRate: number, estimated = false) => ({ spells: ids.map((id) => ({ id })), pickRate, estimated });
  const flashGhost = row([4, 6], 0.6);
  const ghostBarrier = row([6, 21], 0.001);
  const ghostMark = row([6, 32], 0.4);
  const rows = [flashGhost, ghostBarrier, ghostMark];
  it("tags a rare pair without Flash", () => expect(fewPlayersSpell(ghostBarrier, rows)).toBe(true));
  it("leaves a popular pair without Flash alone", () => expect(fewPlayersSpell(ghostMark, rows)).toBe(false));
  it("never tags a Flash pair in the table", () => expect(fewPlayersSpell(row([4, 21], 0.001), rows)).toBe(false));
  it("tags a rare leading Flash pair on the card (flashToo)", () => expect(fewPlayersSpell(row([1, 4], 0.001), rows, 0.25, true)).toBe(true));
  it("leaves a popular leading Flash pair alone", () => expect(fewPlayersSpell(row([4, 32], 0.9), rows, 0.25, true)).toBe(false));
  it("skips estimated rows", () => expect(fewPlayersSpell(row([6, 21], 0.001, true), rows)).toBe(false));
});

describe("starterLast (new-account spell pairs never lead, spell study 2026-11-28)", () => {
  it("moves starter pairs after the rest, each group keeping its order", () => {
    const rows = [{ k: "ghost+barrier", starter: true }, { k: "flash+mark" }, { k: "ghost+heal", starter: true }, { k: "flash+ghost" }];
    expect(starterLast(rows).map((r) => r.k)).toEqual(["flash+mark", "flash+ghost", "ghost+barrier", "ghost+heal"]);
  });
  it("leaves a list without starter pairs alone", () => {
    const rows: { k: string; starter?: boolean }[] = [{ k: "a" }, { k: "b" }];
    expect(starterLast(rows)).toEqual(rows);
  });
});

describe("spellOrder (a pair leads only clearly ahead of the most-played one, Nico 2026-12-24: Ashe's Ghost + Clarity)", () => {
  const pair = (k: string, pickRate: number, winRate: number, games: number, pooled?: number, starter?: boolean) => ({
    k,
    pickRate,
    winRate,
    games,
    ...(pooled ? { pooled: { winRate, games: pooled, patches: 4 } } : {}),
    ...(starter ? { starter } : {}),
  });
  const order = (rows: ReturnType<typeof pair>[]) => spellOrder(rows).map((r) => r.k);
  const usual = pair("flash+ghost", 0.67, 0.442, 6238335, 14000000);
  it("keeps the most-played pair first when a rare pair's lead is within its own error (1.4 pts, error 0.8)", () => {
    expect(order([pair("ghost+clarity", 0.0002, 0.456, 1905, 3973), usual, pair("flash+mark", 0.27, 0.435, 2564097)])).toEqual([
      "flash+ghost",
      "ghost+clarity",
      "flash+mark",
    ]);
  });
  it("lets a rare pair lead when it is clearly ahead (Irelia's Cleanse + Flash: 3.1 pts, error 0.5)", () => {
    expect(order([pair("cleanse+flash", 0.0019, 0.473, 4343, 9144), usual])).toEqual(["cleanse+flash", "flash+ghost"]);
  });
  it("takes the best clear pair when a better-scored one is not clear", () => {
    expect(order([pair("lucky", 0.0002, 0.456, 1905, 3973), pair("clear", 0.02, 0.45, 180000), usual])).toEqual(["clear", "flash+ghost", "lucky"]);
  });
  it("still never leads with too few games or a new account's pair", () => {
    expect(order([pair("few", 0.0001, 0.7, 300), pair("ghost+barrier", 0.0005, 0.5, 4426, 13000, true), usual])).toEqual([
      "flash+ghost",
      "few",
      "ghost+barrier",
    ]);
  });
  it("leaves rows without real game counts alone", () => {
    const rows: { k: string; pickRate: number; winRate: number; games?: number }[] = [
      { k: "a", pickRate: 0.4, winRate: 0.51 },
      { k: "b", pickRate: 0.5, winRate: 0.5 },
    ];
    expect(spellOrder(rows)).toEqual(rows);
  });
});
