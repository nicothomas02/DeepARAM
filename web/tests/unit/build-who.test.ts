import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { teamFitData } from "@/lib/team-fit";
import { applierEnds, bestApplier, SERPENTS_FANG, type TeamFitData } from "@/lib/team-fit-score";

// Best pick's "Who should build anti-heal and Serpent's Fang" (components/TeamFit.tsx, research/antiheal).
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
  it("picks the teammate with the highest score, skipping unscored ones", () => {
    const t: TeamFitData = { patch: null, champions: {}, pairs: {}, archetypes: {},
      buildWho: { antiheal: { A: 10, B: 80, C: 50 }, item: {}, fang: { C: 90 }, items: {} } };
    expect(bestApplier(t, ["A", "B", "C"], "antiheal")).toBe("B");
    expect(bestApplier(t, ["A", "B", "C"], "fang")).toBe("C");
    expect(bestApplier(t, ["A", "B"], "fang")).toBeNull();
    expect(bestApplier(t, [], "antiheal")).toBeNull();
    expect(applierEnds(t, "antiheal", 2)).toEqual({ top: ["B", "C"], bottom: ["A", "C"] });
  });
});
