import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import augmentNames from "@/data/augment-names.json";
import { FLASH_AUGMENTS, MARK_AUGMENTS, SPELL_AUGMENTS, ULTIMATE_AUGMENTS, augmentConflict, UPGRADES, REQUIRES, locked, rerollAdvice, rankAugments, type Picks } from "@/lib/engine/build-engine";

// The engine's hand-kept augment lists, checked against the wiki's own augment text (data/wiki/mayhem_augments.json,
// Module:MayhemAugmentData) and the game's item text, so an augment added or reworded by a patch can't silently fall
// out of a rule (augment deep review, 2026-11-28).

const WIKI = JSON.parse(readFileSync("../data/wiki/mayhem_augments.json", "utf8")) as Record<string, string>;
const ITEMS = JSON.parse(readFileSync("public/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default/v1/items.json", "utf8")) as { id: number; name: string; description?: string }[];
const NAMES = augmentNames as Record<string, string>;
const key = (s: string) => s.toLowerCase().replace(/^(quest|pentakill):\s*/, "").replace(/[^a-z0-9]/g, "");

describe("augment lists follow the wiki text", () => {
  it("every augment that takes a summoner spell slot is in a spell list (augmentConflicts)", () => {
    const takesSlot = Object.entries(WIKI)
      .filter(([, t]) => /replace a summoner spell|prompted to replace one of your summoner spells/i.test(t))
      .map(([n]) => key(n));
    expect(takesSlot.length).toBeGreaterThan(10);
    const missing = takesSlot.filter((k) => !MARK_AUGMENTS.has(k) && !FLASH_AUGMENTS.has(k) && !SPELL_AUGMENTS.has(k));
    expect(missing).toEqual([]);
  });

  it("every augment that only works through your ultimate clashes with Back To Basics", () => {
    // Augments whose text names the ultimate but that keep most of their value without it: Back To Basics itself,
    // Jeweled Gauntlet (all abilities crit), Spin To Win (spin abilities; more on an ultimate), Chain Reaction and
    // Terrain'd (an upgraded ability; more if it's the ultimate).
    const partial = new Set(["backtobasics", "jeweledgauntlet", "spintowin", "chainreaction", "terraind"]);
    const named = Object.entries(WIKI).filter(([, t]) => /ultimate/i.test(t)).map(([n]) => key(n)).filter((k) => !partial.has(k));
    expect(named.length).toBeGreaterThan(12);
    expect(named.filter((k) => !ULTIMATE_AUGMENTS.has(k))).toEqual([]);
    // Every listed one is a real augment name (catches typos), and Terror (always on the ultimate) is in.
    const all = new Set(Object.keys(WIKI).map(key));
    expect([...ULTIMATE_AUGMENTS].filter((k) => !all.has(k))).toEqual([]);
    expect(ULTIMATE_AUGMENTS.has("terror")).toBe(true);
  });

  it("DOOM and Terror go last once Back To Basics is taken, and the other way round", () => {
    const picks = { augments: { 1004: ["Back To Basics", "prismatic"], 3173: ["DOOM", "gold"], 2065: ["Terror", "gold"], 1022: ["Deft", "silver"] }, champions: {}, pairs: {} } as unknown as Picks;
    expect(augmentConflict(picks, [1004], 3173)).toMatch(/seals your ultimate/);
    expect(augmentConflict(picks, [3173], 1004)).toMatch(/seals your ultimate/);
    expect(augmentConflict(picks, [1004], 2065)).toMatch(/seals your ultimate/);
    expect(augmentConflict(picks, [1004], 1022)).toBeNull();
  });

  it("every item an Upgrade augment names is one the wiki text lists (by name or by its passive family)", () => {
    const byKey = new Map(Object.entries(WIKI).map(([n, t]) => [key(n), t]));
    const item = new Map(ITEMS.map((x) => [x.id, x]));
    const bad: string[] = [];
    for (const [aug, ids] of Object.entries(UPGRADES)) {
      const text = byKey.get(key(NAMES[aug] ?? "")) ?? "";
      expect(text, NAMES[aug]).not.toBe("");
      // "Upgrades all Spellblade items" / "empowering Immolate": the family's passive is in the item's own text.
      const family = [...text.matchAll(/(?:Upgrades all (\w+) items|empowering (\w+))/g)].map((m) => (m[1] ?? m[2]).toLowerCase());
      for (const id of ids) {
        const it = item.get(id);
        const ok = !!it && (text.includes(it.name) || family.some((f) => (it.description ?? "").toLowerCase().includes(f)));
        if (!ok) bad.push(`${NAMES[aug]} -> ${it?.name ?? id}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("every live Upgrade augment is in UPGRADES", () => {
    // The newest patch AramHex has (was pinned to 16.23, which would have kept checking 16.23's pool after a patch).
    const latest = JSON.parse(readFileSync("../data/aramhex/patches/index.json", "utf8")).latest;
    const live = Object.keys(JSON.parse(readFileSync(`../data/aramhex/patches/${latest}/augment_info.json`, "utf8")));
    const upgrades = live.filter((id) => /^Upgrade /.test(NAMES[id] ?? ""));
    expect(upgrades.filter((id) => !UPGRADES[Number(id)])).toEqual([]);
  });

  it("augments the wiki says need another augment are in REQUIRES", () => {
    const needs = Object.entries(WIKI).filter(([, t]) => /cannot be rolled unless you have/i.test(t)).map(([n]) => key(n));
    const req = new Set(Object.keys(REQUIRES).map((id) => key(NAMES[id] ?? "")));
    expect(needs.filter((k) => !req.has(k))).toEqual([]);
  });
});

describe("Flashbang is never drawn without Flashy", () => {
  // A toy pool: Flashbang (1187) scores far above everything else at Silver; Flashy is 1116.
  const silver = [1187, 1022, 1007, 1037, 1105, 1170, 1204, 1025, 1026, 1028, 1044];
  const picks = {
    augments: Object.fromEntries([...silver.map((id) => [id, [NAMES[id], "silver"]]), [1116, ["Flashy", "gold"]]]),
    champions: { ashe: [...silver.map((id, i) => [id, id === 1187 ? 0.2 : 0.01 * i]), [1116, 0.02]] },
    pairs: {},
  } as unknown as Picks;

  it("locked() follows what you hold", () => {
    expect(locked(1187, [])).toBe(true);
    expect(locked(1187, [1116])).toBe(false);
    expect(locked(1022, [])).toBe(false);
  });

  it("a reroll's expected draw leaves Flashbang out until Flashy is taken", () => {
    const offered = [{ id: 1022 }, { id: 1007 }, { id: 1037 }];
    const without = rerollAdvice(picks, rankAugments(picks, "ashe", []), offered, []);
    const withFlashy = rerollAdvice(picks, rankAugments(picks, "ashe", [1116]), offered, [1116]);
    expect(without && withFlashy).toBeTruthy();
    // Only Flashy's holder can draw the 20-point card, so only they gain much from a reroll.
    expect(withFlashy!.gain).toBeGreaterThan(without!.gain + 1);
  });
});
