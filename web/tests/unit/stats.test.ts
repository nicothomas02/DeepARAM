import { describe, expect, it } from "vitest";
import { diffInterval, gamesNeeded, halfWidth, MIN_GAMES, sampleLevel, wilson } from "@/lib/stats";
import { champStats, type PatchRow } from "@/lib/tiers";
import { gamesFor, matchesByPatch, patchMatches } from "@/lib/sample";
import { duoRows } from "@/lib/duos";
import { championPage } from "@/lib/champion-page";
import { liveWithChange } from "@/lib/champions";
import { livePatch } from "@/lib/highlights";
import { readRepoJson } from "@/lib/repo-data";
import championIds from "@/data/champion-ids.json";

// Confidence intervals (lib/stats.ts mirrors data/stats/intervals.py; tests/data/test_data_stats.py checks the same values).
describe("Wilson interval", () => {
  const r4 = ([lo, hi]: [number, number]) => [Math.round(lo * 1e4) / 1e4, Math.round(hi * 1e4) / 1e4];

  it("matches Newcombe (1998) table I", () => {
    expect(r4(wilson(81 / 263, 263))).toEqual([0.2553, 0.3662]);
    expect(r4(wilson(15 / 148, 148))).toEqual([0.0624, 0.1605]);
  });

  it("stays inside 0 to 1 and covers everything with no games", () => {
    expect(wilson(1, 5)[1]).toBe(1);
    expect(wilson(0, 5)[0]).toBe(0);
    expect(wilson(0.5, 0)).toEqual([0, 1]);
  });

  it("narrows as games grow", () => {
    const w = [10, 100, 1000, 1e5].map((n) => halfWidth(0.52, n));
    expect([...w].sort((a, b) => b - a)).toEqual(w);
    expect(halfWidth(0.5, 1e5)).toBeLessThan(0.004);
  });
});

describe("difference of two rates", () => {
  it("matches Newcombe (1998) table II", () => {
    const [lo, hi] = diffInterval(56 / 70, 70, 48 / 80, 80);
    expect(lo).toBeCloseTo(0.0524, 4);
    expect(hi).toBeCloseTo(0.3339, 4);
  });

  it("is the shifted Wilson interval against a fixed baseline", () => {
    const [lo, hi] = diffInterval(0.56, 1000, 0.5, Infinity);
    const [wl, wh] = wilson(0.56, 1000);
    expect(lo).toBeCloseTo(wl - 0.5, 10);
    expect(hi).toBeCloseTo(wh - 0.5, 10);
  });
});

describe("sample levels", () => {
  it("flags too few, few and enough games", () => {
    expect(sampleLevel(undefined)).toBe("none");
    expect(sampleLevel(MIN_GAMES - 1)).toBe("none");
    expect(sampleLevel(100)).toBe("low");
    expect(sampleLevel(gamesNeeded() + 10)).toBe("ok");
    expect(gamesNeeded()).toBeGreaterThan(350);
    expect(gamesNeeded()).toBeLessThan(420);
  });
});

describe("estimated games behind the stats", () => {
  const row = (name: string, win_rate: number, pick_rate: number, patch: string): PatchRow => ({
    patch, days: 14, name, win_rate, pick_rate, damage: null, tank: null, kp: null, dead: null, augs: "",
  });

  it("knows every patch's matches", () => {
    const m = matchesByPatch()!;
    expect(Object.keys(m).length).toBeGreaterThan(10);
    for (const v of Object.values(m)) expect(v).toBeGreaterThan(1e5);
    expect(patchMatches("not-a-patch")).toBeGreaterThan(1e6); // falls back to a typical two weeks
    expect(gamesFor([{ patch: "16.21", pick_rate: 0.1 }])).toBeCloseTo(0.1 * m["16.21"], 0);
  });

  it("gives champStats an effective sample, below the raw total when older patches count for less", () => {
    const matches = { a: 1e6, b: 1e6 };
    const one = champStats([row("Ahri", 0.5, 0.1, "b")], new Set(["b"]), matches)[0];
    expect(one.sample).toBeCloseTo(1e5, 0);
    const two = champStats([row("Ahri", 0.5, 0.1, "a"), row("Ahri", 0.5, 0.1, "b")], new Set(["a", "b"]), matches)[0];
    expect(two.sample!).toBeGreaterThan(1e5);
    expect(two.sample!).toBeLessThan(2e5);
    expect(champStats([row("Ahri", 0.5, 0.1, "b")], new Set(["b"]))[0].sample).toBeUndefined();
  });

  it("puts games on live champions, their builds and duo pairs", () => {
    const live = liveWithChange().live;
    expect(live.every((c) => (c.sample ?? 0) > 1000)).toBe(true);
    const p = championPage(live[0].name)!;
    const rows = [...p.core, ...p.items];
    expect(rows.length).toBeGreaterThan(0);
    // On a new patch's first days the AramHex rows carry over from its latest patch (data/aramhex/merge.py
    // carry_patch; Nico 2026-12-10), so their games are bounded by the champion's games on that patch.
    const cid = (championIds as Record<string, number>)[live[0].name];
    const raw = readRepoJson<{ aramhex_patch?: string; core_patch?: string; items_patch?: string }>(`data/cn/builds/${cid}.json`);
    const heroGames = (patch: string) => readRepoJson<Record<string, [number, number]>>(`data/aramhex/patches/${patch}/heroes.json`)![String(cid)][0];
    const carried = raw?.aramhex_patch && raw.aramhex_patch !== livePatch() ? raw.aramhex_patch : null;
    // AramHex rows count AramHex's own games, so on the live patch they are bounded by the champion's AramHex games
    // there, which can top the site's effective sample (pooled patches weigh less; Yasuo 2026-12-24: boots on 7.53M
    // AramHex games against a 6.93M effective sample).
    const sample = carried ? heroGames(carried) : Math.max(live[0].sample!, raw?.aramhex_patch ? heroGames(raw.aramhex_patch) : 0);
    // A table AramHex itself carried over from an earlier patch (16.24 seq 26: 16.23's items, boots and cores) keeps
    // that patch's own counts and pick rates (merge.py core_patch, items_patch), so its rows are bounded by the
    // champion's games on that patch, not one day of the live one.
    const coreSample = raw?.core_patch ? heroGames(raw.core_patch) : sample;
    const itemSample = raw?.items_patch ? heroGames(raw.items_patch) : sample;
    // Real games where the data has them (AramHex: item shares use the games without item augments, so at most the
    // champion's games x pick rate), else the champion's games x pick rate.
    for (const [list, n] of [[p.core, coreSample], [p.items, itemSample]] as const) {
      for (const r of list) {
        expect(r.games!).toBeGreaterThan(0);
        // pick rates are stored to four decimals, so a row with ~100 games can read 0
        expect(r.games!).toBeLessThanOrEqual(n * (r.pickRate + 0.00005) * 1.05);
      }
    }
    const pairs = duoRows();
    expect(pairs.every((d) => typeof d.games === "number" && d.games > 0)).toBe(true);
  });
});
