import { describe, expect, it } from "vitest";
import { championPage, pathStyle } from "@/lib/champion-page";
import { itemRoles } from "@/lib/items";
import ids from "@/data/champion-ids.json";

// A build tab's style tag names the style of that build's own items (Nico 2026-12-05: "Recommended briar build is
// tagged crit but has not crit items"): the Recommended and Most popular tabs read it from their cores.
describe("build tab styles follow their items", () => {
  const pages = Object.keys(ids).filter((a) => !a.startsWith("Jade_")).map((a) => [a, championPage(a)] as const);

  it("Recommended's style is its own core's, for every champion", () => {
    const bad = pages.flatMap(([a, p]) => {
      const r = p?.recommended;
      return r && r.style !== pathStyle(r.core.items, itemRoles) ? [a] : [];
    });
    expect(bad).toEqual([]);
  });

  it("Briar's Recommended isn't called crit when it has no crit item", () => {
    const r = championPage("Briar")?.recommended;
    if (!r) return;
    if (!r.core.items.some((i) => itemRoles(i).includes("crit"))) expect(r.style).not.toBe("crit");
  });

  it("Most popular's style is the popular core's", () => {
    const bad = pages.flatMap(([a, p]) => {
      if (!p) return [];
      const c = p.popular ?? p.core[0];
      return c && p.popularStyle !== pathStyle(c.items, itemRoles) ? [a] : [];
    });
    expect(bad).toEqual([]);
  });
}, 600000);
