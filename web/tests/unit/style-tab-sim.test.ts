// Build tab DeepBuilds (lib/champion-page.ts styleTabSim, data/style-tab-sim.json from research/page-review/): Nico
// 2026-12-05 "each build tab default to DeepScore recommended (win rate and simulator tested) but also have option to
// show most popular ... ap Zeri would show nashor for default recommended but toggling popular would show malignance".
import { describe, expect, it } from "vitest";
import { styleTabSim, type BuildOption } from "@/lib/champion-page";
import data from "@/data/style-tab-sim.json";

const ROWS = (data as unknown as { champions: Record<string, Record<string, { verdict: string; swaps: [number, number][] }>> }).champions;
// a tab as the page builds it: core + the 4th-6th picks (ItemRow.full); only the fields styleTabSim reads
const tab = (style: string, core: number[], picks: number[], main = false) =>
  ({ style, main, core: { items: core, full: picks.map((i) => ({ items: [i] })) } }) as unknown as Pick<BuildOption, "style" | "core" | "main">;

describe("style tab DeepBuilds", () => {
  it("AP Zeri: DeepBuild has Nashor's Tooth and Void Staff in Malignance's and Gunblade's slots; Popular keeps them", () => {
    const s = styleTabSim("Zeri", tab("ap", [4645, 3118, 3089], [3100, 3146]))!;
    expect(s.verdict).toBe("ship");
    expect(s.popular).toEqual([4645, 3118, 3089, 3100, 3146]);
    expect(s.recommended).toEqual([4645, 3115, 3089, 3100, 3135]);
    expect(s.projected).toBeUndefined();
  });

  it("all or nothing: no DeepBuild when a swapped item has left the tab's path", () => {
    expect(styleTabSim("Zeri", tab("ap", [4645, 3089, 3100], [3146, 3157]))).toBeNull();
  });

  it("main tabs and champions without a row never change", () => {
    expect(styleTabSim("Zeri", tab("ap", [4645, 3118, 3089], [3100, 3146], true))).toBeNull();
    expect(styleTabSim("Zeri", tab("tank", [3068, 3075], []))).toBeNull();
  });

  it("only ship rows change the default; projected paths sit behind the Popular toggle", () => {
    for (const styles of Object.values(ROWS)) for (const r of Object.values(styles)) expect(["ship", "projected"]).toContain(r.verdict);
    const proj = Object.entries(ROWS).flatMap(([id, st]) => Object.entries(st).filter(([, r]) => r.verdict === "projected").map(([s, r]) => ({ id, s, r })));
    expect(proj.length).toBeGreaterThan(0);
  });
});
