// The Apple TV app decodes /data/tv.json (archived on branch archive/apple-watch-tv-2026-11-29, TVData.swift); these checks keep the
// fields it needs present and in the shape it expects.
import { describe, expect, it } from "vitest";
import { SHOW_AUGMENT_SCORES, SHOW_AUGMENT_WIN_RATES } from "@/lib/augment-policy";
import { tvData } from "@/lib/tv";

describe("Apple TV data", () => {
  const d = tvData();

  it("uses the public patch number", () => {
    expect(d.patch).toMatch(/^2\d\.\d{1,2}$/);
  });

  it("has champions with tiers, icons and quick builds", () => {
    expect(d.champions.length).toBeGreaterThan(150);
    expect(d.champions.filter((c) => c.tier).length).toBeGreaterThan(100);
    for (const c of d.champions) {
      expect(c.icon).toBe(`/icons/champions/${c.id}.webp`);
      expect(Object.keys(c.augments).sort()).toEqual(["gold", "prismatic", "silver"]);
      for (const i of c.items) expect(i.name).toBeTruthy();
    }
  });

  it("has an augment tier list for every rarity", () => {
    for (const r of ["prismatic", "gold", "silver"]) expect(d.augments.filter((a) => a.rarity === r).length).toBeGreaterThan(5);
    // Augment tier letters come from the DeepScore, which the public pick rate view leaves out (lib/augment-policy.ts).
    for (const a of d.augments) expect(Boolean(a.tier)).toBe(SHOW_AUGMENT_SCORES);
    // and no augment win rate while Riot's policy rules them out
    for (const a of d.augments) expect(a.winRate === null).toBe(!SHOW_AUGMENT_WIN_RATES);
  });

  it("carries the PBE changes when there are any", () => {
    if (!d.pbe) return;
    expect(d.pbe.label).toBeTruthy();
    expect(Array.isArray(d.pbe.augments.changed)).toBe(true);
    expect(Array.isArray(d.pbe.modeChanges)).toBe(true);
  });
});
