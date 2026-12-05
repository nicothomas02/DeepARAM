import { describe, expect, it } from "vitest";
import { championPage, styleTabSim } from "@/lib/champion-page";
import data from "@/data/style-tab-sim.json";

const ROWS = (data as unknown as { champions: Record<string, Record<string, { verdict: string; swaps: [number, number][] }>> }).champions;

describe("style tab DeepBuilds (Nico 2026-12-05: AP Zeri shows Nashor's, Popular shows Malignance)", () => {
  it("AP Zeri's DeepBuild swaps Malignance for Nashor's Tooth; Popular keeps Malignance", () => {
    const p = championPage("Zeri")!;
    const ap = p.builds.find((b) => b.style === "ap")!;
    const s = styleTabSim("Zeri", ap)!;
    expect(s.verdict).toBe("ship");
    expect(s.popular.map((i) => i % 10000)).toContain(3118);
    expect(s.recommended.map((i) => i % 10000)).toContain(3115);
    expect(s.recommended.map((i) => i % 10000)).not.toContain(3118);
    expect(s.recommended.length).toBe(s.popular.length);
  });

  it("only ship rows change the default; projected paths sit behind the toggle; main tabs never change", () => {
    for (const styles of Object.values(ROWS)) for (const r of Object.values(styles)) expect(["ship", "projected"]).toContain(r.verdict);
    const p = championPage("Zeri")!;
    expect(styleTabSim("Zeri", p.builds.find((b) => b.main)!)).toBeNull();
    for (const b of p.builds) {
      const s = styleTabSim("Zeri", b);
      if (!s) continue;
      if (s.verdict === "ship") expect(s.projected).toBeUndefined();
      else expect(s.recommended).toEqual(s.popular);
    }
  }, 120000);
});
