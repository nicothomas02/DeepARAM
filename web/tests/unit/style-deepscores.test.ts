import { describe, expect, it } from "vitest";
import { championPage } from "@/lib/champion-page";
import { championSummary, styleDeepScores, tierListBuildScores } from "@/lib/champions";

// Champion page build tabs read the Tier List's DeepScore (Nico 2026-12-05: Braum's Recommended Tank 35 beside his
// Tier List row's 38; Ahri's tabs 34 beside 63).
describe("build tab DeepScores on the Tier List's scale", () => {
  it("a champion the Tier List splits by build gets its build rows' scores", () => {
    const listed = tierListBuildScores("Karma");
    if (!Object.keys(listed).length) return; // the split file is for another patch
    const p = championPage("Karma")!;
    const tabs = styleDeepScores("Karma", p.builds.map((b) => ({ style: b.style, share: b.share, winRate: b.winRate })));
    for (const [style, score] of Object.entries(listed)) if (style in tabs) expect(tabs[style], style).toBe(score);
  });

  it("scores sit on the champions' 0-100 scale, and a bigger lead scores higher", () => {
    const c = championSummary("Braum")!;
    expect(c.deepScore).toBeGreaterThanOrEqual(0);
    const s = styleDeepScores("Braum", [
      { style: "tank", share: 0.5, winRate: 0.47 },
      { style: "enchanter", share: 0.5, winRate: 0.51 },
    ]);
    expect(s.enchanter).toBeGreaterThan(s.tank);
    for (const v of Object.values(s)) expect(v >= 0 && v <= 100).toBe(true);
  });
});
