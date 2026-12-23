import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { teamFitData } from "@/lib/team-fit";
import { SERPENTS_FANG } from "@/lib/team-fit-score";
import { buildWho } from "@/lib/build-who";

// Who should build anti-heal and Serpent's Fang (research/antiheal): the desktop app's team-fit.json and the Tier
// List's Anti-heal & anti-shield tables (components/BuildWho.tsx, lib/build-who.ts).
describe("build-who", () => {
  const d = teamFitData();
  const bw = d.buildWho!;
  it("scores known champions 0-100 and names a Grievous Wounds item for each", () => {
    expect(Object.keys(bw.antiheal).length).toBeGreaterThan(100);
    for (const [a, s] of Object.entries(bw.antiheal)) {
      expect(d.champions[a] ?? d.ids?.[a], a).toBeDefined();
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(100);
    }
    for (const id of Object.values(bw.item)) expect([3165, 3033, 6609, 3075, 3011]).toContain(id);
  });
  it("ships names and icons for every item it shows", () => {
    for (const id of [...Object.values(bw.item), SERPENTS_FANG]) {
      expect(bw.items[id]?.name, String(id)).toBeTruthy();
      expect(bw.items[id]?.icon, String(id)).toMatch(/^\//);
    }
  });
  it("scores Serpent's Fang for AD champions only, a subset of the anti-heal list", () => {
    for (const a of Object.keys(bw.fang)) expect(bw.antiheal[a]).toBeDefined();
    expect(Object.keys(bw.fang).length).toBeLessThan(Object.keys(bw.antiheal).length);
  });
  it("lists every scored champion, best score first, with an anti-heal item its players finish", () => {
    const w = buildWho();
    expect(w.antiheal.length).toBe(Object.keys(bw.antiheal).length);
    expect(w.fang.length).toBe(Object.keys(bw.fang).length);
    for (const list of [w.antiheal, w.fang])
      for (let i = 1; i < list.length; i++) expect(list[i - 1].score).toBeGreaterThanOrEqual(list[i].score);
    const withItem = w.antiheal.filter((r) => r.item !== null);
    expect(withItem.length).toBeGreaterThan(w.antiheal.length * 0.9);
    for (const r of withItem) {
      expect(w.items[r.item!]?.name, r.champion).toBeTruthy();
      expect(r.buy, r.champion).toBeGreaterThan(0);
      if (r.part !== null) expect(w.items[r.part]?.name).toBeTruthy();
    }
    // Thornmail's cheap part is Bramble Vest, Mortal Reminder's Executioner's Calling.
    expect(w.antiheal.find((r) => r.item === 3075)?.part).toBe(3076);
    expect(w.antiheal.find((r) => r.item === 3033)?.part).toBe(3123);
    expect(w.items[SERPENTS_FANG]).toBeDefined();
  });
  // Nico 2026-12-23: the Serpent's Fang heading says who the table lists ("AD champions only ... · N champions"), from
  // the rule the research used (rank.py: at least half the damage physical), so mages missing from it are explained.
  it("hands the page the Serpent's Fang table's rule, and it matches who the table lists", () => {
    const w = buildWho();
    expect(w.fangMinPhysical).toBe(0.5);
    const rows = (JSON.parse(readFileSync(join(__dirname, "../../../research/antiheal/rankings.json"), "utf8")) as {
      rows: { name: string; phys_share: number; fang_ad?: number | null }[];
    }).rows;
    const ad = rows.filter((r) => r.phys_share >= w.fangMinPhysical!);
    expect(ad.length).toBe(w.fang.length);
    for (const r of rows) expect(r.fang_ad != null, r.name).toBe(r.phys_share >= w.fangMinPhysical!);
  });
});
