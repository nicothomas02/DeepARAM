import { describe, expect, it } from "vitest";
import { augmentContext } from "@/lib/augment-context";
import { readRepoJson } from "@/lib/repo-data";

// The champion page's augment chips (Nico 2026-12-11): stat gains at level 18 over real builds, rolled forms, real or
// estimated damage-type shifts and Simulator estimates. Never a win rate (owner-only).
describe("augment context chips data", () => {
  const all = readRepoJson<{ champions: Record<string, Record<string, Record<string, unknown>>> }>("data/estimates/augment_context.json")!.champions;
  it("covers most champions and carries no win rates", () => {
    expect(Object.keys(all).length).toBeGreaterThan(150);
    expect(JSON.stringify(all)).not.toMatch(/win|lift|edge/i);
  });
  it("adds Blunt Force's AD and Hand of Baron's AP where they should", () => {
    const blunt = Object.entries(augmentContext("Zeri") ?? {}).find(([, v]) => v.stat && v.stat.ad > 30);
    expect(blunt).toBeDefined();
    const ahri = augmentContext("Ahri")!;
    expect(Object.values(ahri).some((v) => v.stat && v.stat.ap > 100 && v.stat.ad < 5)).toBe(true);
    // Mad Scientist: each form, not a sheet that rolled one
    expect(Object.values(ahri).some((v) => v.forms && v.forms.big.ap > 50 && v.forms.small.ah > 0)).toBe(true);
  });
  it("keeps damage-type shares as fractions that add up", () => {
    for (const champ of Object.values(all))
      for (const v of Object.values(champ)) {
        const mixes = [v.mix, (v.sim as { mix?: unknown } | undefined)?.mix].filter(Boolean) as { from: number[]; to: number[] }[];
        for (const m of mixes) for (const s of [m.from, m.to]) expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 1);
      }
  });
  it("leaves the lobby-measured damage shift and build counts off the public page (2026-12-14)", () => {
    for (const alias of ["Ahri", "Zeri", "Jinx"])
      for (const v of Object.values(augmentContext(alias) ?? {})) {
        expect(v.mix).toBeUndefined();
        expect(v.builds).toBeUndefined();
        expect(v.from).toBeUndefined();
      }
  });
});
