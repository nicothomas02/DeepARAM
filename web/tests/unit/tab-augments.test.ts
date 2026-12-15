import { describe, expect, it } from "vitest";
import { championPage } from "@/lib/champion-page";
import { championPlaystyles } from "@/lib/fun-builds";
import { nicheNeeds, offType, projectedNeeds } from "@/lib/tab-augments";

// Nico 2026-12-07: "Maybe add an '!' in front of build tabs that rely on specific augment(s) like ap qiyana needing
// overloaded/escapade". The page marks a tab from data alone (lib/tab-augments.ts), the same rule for every champion.
describe("build tabs that rely on augments", () => {
  it("AP Qiyana relies on escAPADe or her AP players' other trigger augments (converter first)", () => {
    const b = championPage("Qiyana")!.builds.find((x) => x.style === "ap" && x.niche)!;
    expect(offType("Qiyana", "ap")).toBe(true);
    const n = nicheNeeds("Qiyana", "ap", "ap", b.triggers ?? [])!;
    expect(n.all).toBe(false);
    expect(n.augments[0].id).toBe(1206); // escAPADe
    // The rest come from data (niche_builds.json triggers: z >= 4 among archive holders), so which ones make the cut
    // moves with the archive: Overloaded (2123) dropped below the bar in the 16.24 refresh. Any of them is enough.
    expect(n.augments.length).toBeGreaterThan(1);
    for (const a of n.augments) expect(b.triggers).toContain(a.id);
  });

  it("a style in the champion's own damage type that does fine alone has no marker", () => {
    // Vi's on-hit build is ahead of her usual one in the simulator with no augment
    const b = championPage("Vi")!.builds.find((x) => x.style === "onhit" && x.niche);
    if (b) expect(nicheNeeds("Vi", "onhit", "onhit", b.triggers ?? [])).toBeNull();
    expect(nicheNeeds("Vi", "onhit", "onhit", [])).toBeNull();
  });

  it("a Hybrid tab needs both augments of its pair", () => {
    const f = championPlaystyles("Graves").find((x) => x.combo)!;
    const n = projectedNeeds("Graves", f.style, f.augments.map((a) => a.id), f.combo!.map((a) => a.id))!;
    expect(n.all).toBe(true);
    expect(n.augments.map((a) => a.id)).toEqual(f.combo!.map((a) => a.id));
    expect(n.augments.every((a) => a.icon && a.name)).toBe(true);
  });

  it("a projected off-type playstyle relies on its converter only", () => {
    // escAPADe turns AP into attack damage for a physical champion; ADAPt the other way round
    expect(projectedNeeds("Yasuo", "ap", [1206, 1047], undefined)?.augments.map((a) => a.id)).toEqual([1206]);
    expect(projectedNeeds("Yasuo", "ap", [1205], undefined)).toBeNull();
    expect(projectedNeeds("Lux", "fighter", [1205, 1029], undefined)?.augments.map((a) => a.id)).toEqual([1205]);
    expect(projectedNeeds("Lux", "ap", [1205], undefined)).toBeNull();
  });
});
