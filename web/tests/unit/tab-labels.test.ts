import { describe, expect, it } from "vitest";
import { championPage, labelFits } from "@/lib/champion-page";
import { styleRoles } from "@/lib/items";
import { pageTabPaths, tabLabelMismatches } from "@/lib/tab-labels";
import ids from "@/data/champion-ids.json";

// Every build tab's name fits the items it opens on (Nico 2026-12-06: "make sure builds match. For example, only tank
// item in 'tank' Yunara build is titanic hydra"): at least half its items count toward the name, or the name is the
// class most of them count toward (two or more). Items count by class (labelStyles): an AP item with some health
// (Liandry's, Riftmaker, Bloodletter's) is AP, not tank.
describe("build tab names match their builds", () => {
  const aliases = Object.keys(ids).filter((a) => !a.startsWith("Jade_"));

  it("every champion's tabs, projected ones too", () => {
    const bad = aliases.flatMap((a) => {
      const p = championPage(a);
      return p ? tabLabelMismatches(a, p).map((t) => `${a} ${t.kind} ${t.style}: ${t.items.join(" ")}`) : [];
    });
    expect(bad).toEqual([]);
    expect(aliases.length).toBeGreaterThanOrEqual(173);
  });

  it("Yunara has no Tank tab without tank items", () => {
    const p = championPage("Yunara")!;
    for (const t of pageTabPaths("Yunara", p).filter((x) => x.style === "tank")) {
      expect(t.items.filter((i) => styleRoles(i).includes("tank")).length * 2).toBeGreaterThanOrEqual(t.items.length);
    }
  });

  // Nico 2026-12-06 ("Own playstyle tab"): Yunara's on-hit build around Sword of the Blossoming Dawn is a played tab
  // (data/estimates/played_variants.json), named by its items, never the default.
  it("Yunara's Blossoming Dawn tab is on-hit, played and not the card's", () => {
    const p = championPage("Yunara")!;
    const b = p.builds.find((x) => x.variant === 124011);
    expect(b).toBeDefined();
    expect(b!.played && !b!.main).toBe(true);
    const t = pageTabPaths("Yunara", p).find((x) => x.key === b!.style)!;
    expect(t.style).toBe("onhit");
    expect(t.kind).toBe("played");
    expect([...t.items].sort()).toEqual([124011, 3085, 3087, 3124].sort());
  });

  it("the check counts Liandry's, Riftmaker and Bloodletter's as AP, Titanic Hydra as tank", () => {
    // Yunara's old projected Tank path: Guinsoo's, Titanic Hydra, Liandry's, Riftmaker, Bloodletter's
    const old = [3124, 3748, 6653, 4633, 8010];
    expect(labelFits("tank", old, styleRoles)).toBe(false);
    expect(labelFits("ap", old, styleRoles)).toBe(true);
    expect(labelFits("tank", [3068, 3748, 3084, 3075, 3143], styleRoles)).toBe(true);
  });
}, 900000);
