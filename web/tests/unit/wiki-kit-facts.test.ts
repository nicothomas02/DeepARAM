import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import rankUps from "@/data/rank-ups.json";
import wikiRows from "@/data/kit-interactions-wiki.json";
import { CRIT_CONVERTERS, R_PASSIVE } from "@/lib/engine/build-engine";
import { allKitInteractions } from "@/lib/kit-interactions";
import { rankUpLabels } from "@/lib/rank-ups";

// Rules that rest on niche wiki facts, checked against the wiki's own ability text (data/wiki/kit_facts.json,
// refreshed by data/wiki/kit_facts.py). Nico 2026-11-28: "understand even the most niche details from the wiki".
type Ability = { slot: string; name: string; crit: "scales" | "can" | null; onhit?: { effectiveness: number[] } };
type Champ = { name: string; abilities: Ability[]; conversions?: string[]; rank_ups?: Record<string, string> };
const RAW = JSON.parse(readFileSync(join(process.cwd(), "..", "data", "wiki", "kit_facts.json"), "utf8"));
const FACTS = RAW.champions as Record<string, Champ>;
const SPIN = RAW.spin_to_win as { eligible: Record<string, string[]>; pending: Record<string, string[]> };
type Row = { champion: string; augment: number; keys: string[] };
const GENERATED = (wikiRows as { interactions: Row[] }).interactions;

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

  it("reads which ultimates have a passive from Riot's R text, not a hand list (data/wiki/kit_lists.py)", () => {
    // a "Passive:" heading (Kayn, Jax) or an R that works "passively" (Rek'Sai's marks)
    for (const c of ["kayn", "jax", "reksai", "masteryi"]) expect(R_PASSIVE.has(c), c).toBe(true);
    // a mention of another ability's passive isn't the R's own: Lux's R triggers her innate, Galio's grants his W shield
    for (const c of ["lux", "galio", "draven", "varus"]) expect(R_PASSIVE.has(c), c).toBe(false);
  });

  it("adds Jeweled Gauntlet and Bracelet rows only on abilities the wiki says can already crit", () => {
    const rows = (wikiRows as { interactions: { champion: string; augment: number; keys: string[] }[] }).interactions
      .filter((r) => r.augment === 1048 || r.augment === 3123);
    expect(rows.length).toBeGreaterThan(10);
    for (const r of rows) {
      expect([1048, 3123]).toContain(r.augment);
      if (r.augment === 3123) expect(r.keys).toEqual(["R"]);
      for (const k of r.keys) {
        const forms = FACTS[r.champion].abilities.filter((a) => a.slot === k);
        expect(forms.length, `${r.champion} ${k}`).toBeGreaterThan(0);
        for (const a of forms) expect(a.crit, `${r.champion} ${k} ${a.name}`).toBe("can");
      }
    }
    // Caitlyn's R and Lucian's R only scale with crit chance (more damage, more shots) and don't crit, so the Jeweled
    // augments still make them crit (Nico 2026-12-12 on Lucian's R): no row. Samira's R can crit. Jhin's R crits only on
    // the fourth shot and Miss Fortune's Q only on the bounce, so they get no row for that ability.
    const has = (c: string, aug: number, k: string) => rows.some((r) => r.champion === c && r.augment === aug && r.keys.includes(k));
    expect(has("Samira", 3123, "R")).toBe(true);
    expect(has("Caitlyn", 3123, "R")).toBe(false);
    expect(has("Lucian", 3123, "R")).toBe(false);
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

  it("keeps every Spin To Win note on the wiki's eligible list, and only there", () => {
    // Wiki Mayhem augment notes: "Eligible Abilities" (Katarina's Voracity and Death Lotus, Nocturne's Umbra Blades...);
    // Lillia's W/E and Akshan's Q/E are only "pending for test", so they get no note.
    expect(SPIN.eligible.Katarina).toEqual(["P", "R"]);
    expect(Object.keys(SPIN.eligible).length).toBeGreaterThan(20);
    const shown = allKitInteractions().filter((x) => x.augment === 1214);
    expect(shown.map((x) => x.champion).sort()).toEqual(Object.keys(SPIN.eligible).sort());
    for (const r of shown) {
      expect(r.keys, r.champion).toEqual(SPIN.eligible[r.champion]);
      expect(r.confirmed, r.champion).toBe(true);
    }
    expect(shown.find((x) => x.champion === "Lillia")?.keys).toEqual(["Q"]);
    expect(shown.some((x) => x.champion === "Akshan")).toBe(false);
  });

  it("adds Soul Siphon notes on abilities that crit, not on damage that only grows with crit chance", () => {
    const rows = GENERATED.filter((r) => r.augment === 1077);
    for (const r of rows)
      for (const k of r.keys) expect(FACTS[r.champion].abilities.some((a) => a.slot === k && a.crit === "can"), `${r.champion} ${k}`).toBe(true);
    const keysOf = (c: string) => rows.find((r) => r.champion === c)?.keys ?? [];
    expect(keysOf("Talon")).toEqual(["Q"]); // the wiki's own example, Noxian Diplomacy
    expect(keysOf("Samira")).toEqual(["Q", "R"]);
    expect(keysOf("Caitlyn")).toEqual([]); // her R scales with crit chance but never crits
  });

  it("quotes Lil' Extra Help's ranged numbers for ranged Tristana (wiki: 150 melee / 100 ranged range, 75% / 40% speed)", () => {
    const desc = JSON.parse(readFileSync(join(process.cwd(), "..", "data", "wiki", "mayhem_augments.json"), "utf8"))["Lil' Extra Help"] as string;
    const m = desc.match(/(\d+) \(melee\) \/ (\d+) \(ranged\) bonus attack range and (\d+)% \(melee\) \/ (\d+)% \(ranged\)/);
    expect(m).toBeTruthy();
    const row = allKitInteractions().find((x) => x.champion === "Tristana" && x.text.includes("attack range"))!;
    expect(row.text).toContain(`${m![2]} attack range`);
    expect(row.text).toContain(`${m![4]}% attack speed`);
  });

  it("lets a hand-written row win over a generated one for the same pair", () => {
    const pairs = allKitInteractions().map((x) => `${x.champion.toLowerCase()}/${x.augment}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });
});
