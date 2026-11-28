import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import rankUps from "@/data/rank-ups.json";
import wikiRows from "@/data/kit-interactions-wiki.json";
import { CRIT_CONVERTERS } from "@/lib/engine/build-engine";
import { allKitInteractions } from "@/lib/kit-interactions";
import { rankUpLabels } from "@/lib/rank-ups";

// Rules that rest on niche wiki facts, checked against the wiki's own ability text (data/wiki/kit_facts.json,
// refreshed by data/wiki/kit_facts.py). Nico 2026-11-28: "understand even the most niche details from the wiki".
type Ability = { slot: string; name: string; crit: "scales" | "can" | null; onhit?: { effectiveness: number[] } };
type Champ = { name: string; abilities: Ability[]; conversions?: string[]; rank_ups?: Record<string, string> };
const FACTS = JSON.parse(readFileSync(join(process.cwd(), "..", "data", "wiki", "kit_facts.json"), "utf8")).champions as Record<string, Champ>;

describe("wiki kit facts", () => {
  it("covers every champion with its current abilities only", () => {
    expect(Object.keys(FACTS).length).toBeGreaterThanOrEqual(170);
    // Older versions of a kit keep their wiki data pages; only the abilities on the champion's page count.
    expect(FACTS.Akali.abilities.map((a) => a.name)).not.toContain("Twin Disciplines");
    expect(FACTS.Zed.abilities.map((a) => a.name)).not.toContain("Reaper of Shadows");
  });

  it("labels Aphelios' skill points by the stat they buy (Q attack damage, W attack speed, E lethality)", () => {
    expect(FACTS.Aphelios.rank_ups).toEqual({ Q: "attack damage", W: "attack speed", E: "lethality" });
    expect(rankUpLabels("Aphelios")).toEqual({ Q: "Attack damage", W: "Attack speed", E: "Lethality" });
    // Only champions whose wiki text says their skill points buy stats get labels.
    for (const alias of Object.keys(rankUps)) expect(FACTS[alias].rank_ups, alias).toBeTruthy();
    expect(rankUpLabels("Ashe")).toBeNull();
  });

  it("keeps crit cap's converter list to champions whose passive turns crit over 100% into attack damage", () => {
    const toAd = Object.entries(FACTS)
      .filter(([, c]) => (c.conversions ?? []).some((s) => /critical strike chance in excess of 100% is converted into [\d.]+ bonus attack damage/.test(s)))
      .map(([a]) => a.toLowerCase())
      .sort();
    expect(toAd).toEqual([...CRIT_CONVERTERS].sort());
    // Senna's excess crit becomes life steal, not damage: crit cap still applies to her.
    expect(FACTS.Senna.conversions?.some((s) => /in excess of 100% is converted into % life steal/.test(s))).toBe(true);
  });

  it("adds Jeweled Gauntlet and Bracelet rows only on abilities the wiki says can already crit", () => {
    const rows = (wikiRows as { interactions: { champion: string; augment: number; keys: string[] }[] }).interactions
      .filter((r) => r.augment !== 1058);
    expect(rows.length).toBeGreaterThan(10);
    for (const r of rows) {
      expect([1048, 3123]).toContain(r.augment);
      if (r.augment === 3123) expect(r.keys).toEqual(["R"]);
      for (const k of r.keys) {
        const forms = FACTS[r.champion].abilities.filter((a) => a.slot === k);
        expect(forms.length, `${r.champion} ${k}`).toBeGreaterThan(0);
        for (const a of forms) expect(a.crit, `${r.champion} ${k} ${a.name}`).toBeTruthy();
      }
    }
    // Wiki examples: Caitlyn's R and Lucian's R scale with crit chance; Jhin's R crits only on the fourth shot and
    // Miss Fortune's Q only on the bounce, so they get no row for that ability.
    const has = (c: string, aug: number, k: string) => rows.some((r) => r.champion === c && r.augment === aug && r.keys.includes(k));
    expect(has("Caitlyn", 3123, "R")).toBe(true);
    expect(has("Lucian", 3123, "R")).toBe(true);
    expect(has("Jhin", 3123, "R")).toBe(false);
    expect(has("MissFortune", 1048, "Q")).toBe(false);
  });

  it("adds Mystic Punch rows on exactly the abilities that apply on-hit (Nico 2026-11-28: they trigger it)", () => {
    const rows = (wikiRows as { interactions: { champion: string; augment: number; keys: string[] }[] }).interactions
      .filter((r) => r.augment === 1058);
    const expected = Object.entries(FACTS)
      .map(([alias, c]) => [alias, [...new Set(c.abilities.filter((a) => a.onhit && "QWER".includes(a.slot) && a.slot).map((a) => a.slot))]] as const)
      .filter(([, keys]) => keys.length);
    expect(rows.length).toBe(expected.length);
    for (const [alias, keys] of expected) {
      const r = rows.find((x) => x.champion === alias);
      expect(r?.keys.slice().sort(), alias).toEqual(keys.slice().sort());
    }
    // Wiki: Fiora's Lunge, Yasuo's Steel Tempest and Ezreal's Mystic Shot apply on-hit; Nocturne's and Samira's
    // on-hits come only from their innate empowered attacks, which are basic attacks anyway.
    const keysOf = (c: string) => rows.find((r) => r.champion === c)?.keys ?? [];
    expect(keysOf("Fiora")).toContain("Q");
    expect(keysOf("Yasuo")).toContain("Q");
    expect(keysOf("Ezreal")).toContain("Q");
    expect(keysOf("Nocturne")).toEqual([]);
    expect(keysOf("Samira")).toEqual([]);
    // Master Yi keeps his hand-written row, now confirmed.
    const yi = allKitInteractions().filter((x) => x.champion === "MasterYi" && x.augment === 1058);
    expect(yi).toHaveLength(1);
    expect(yi[0].confirmed).toBe(true);
    expect(yi[0].source).toBeUndefined();
  });

  it("lets a hand-written row win over a generated one for the same pair", () => {
    const pairs = allKitInteractions().map((x) => `${x.champion.toLowerCase()}/${x.augment}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });
});
