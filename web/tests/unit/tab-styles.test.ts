import { describe, expect, it } from "vitest";
import { buildTabStyles, championPage, pathStyle, tabDeepCore, tabPath, variantTabKey } from "@/lib/champion-page";
import { itemRoles, labelRoles, styleRoles } from "@/lib/items";
import ids from "@/data/champion-ids.json";

// A build tab's style tag names the style of that build's own items (Nico 2026-12-05: "Recommended briar build is
// tagged crit but has not crit items"): each reads it from the whole path it shows (tabPath: core and later picks;
// 2026-12-06, Briar's "Lethality" tab's six items were mostly crit).
describe("build tab styles follow their items", () => {
  const pages = Object.keys(ids).filter((a) => !a.startsWith("Jade_")).map((a) => [a, championPage(a)] as const);

  it("Recommended's style is its own core's, for every champion", () => {
    const bad = pages.flatMap(([a, p]) => {
      const r = p?.recommended;
      return r && r.style !== pathStyle(tabPath(r.core), labelRoles) ? [a] : [];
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
      return c && p.popularStyle !== pathStyle(tabPath(c), labelRoles) ? [a] : [];
    });
    expect(bad).toEqual([]);
  });

  // Page review 2026-12-05: Ornn's "Fighter" tab held tank items, Varus's "Crit" tab on-hit ones, and 27 tabs had no
  // style because Mayhem's own Hubris, Rite of Ruin and Sword of Blossoming Dawn read no roles.
  it("each style tab names the style its own items read as, and no two tabs name the same one", () => {
    const bad = pages.flatMap(([a, p]) => {
      if (!p) return [];
      const { order, shown, recAt } = buildTabStyles(p);
      const out: string[] = [];
      p.builds.forEach((b) => {
        if (b.itemStyle !== pathStyle(tabPath(b.main ? b.core : tabDeepCore(a, b)), labelRoles, b.base ?? b.style)) out.push(`${a} ${b.style}: itemStyle`);
      });
      // With a Recommended tab, Most popular comes first and is the card's own build, named by the popular core.
      if (p.recommended && p.builds.length && !p.builds[order[0]].main && p.builds.some((b) => b.main)) out.push(`${a}: Most popular isn't the main build`);
      order.forEach((i, k) => {
        // The main tab names the Recommended path when it opens on it, else the players' path (Recommended went to the
        // tab its items name: Ashe's crit tab).
        const want = k === 0 && p.recommended ? (recAt === i ? p.recommended.style : p.popularStyle) : (p.builds[i].itemStyle ?? p.builds[i].style);
        if (shown[i] !== want) out.push(`${a} ${p.builds[i].style}: shown ${shown[i]}`);
      });
      // one tab per style, niche builds too (Nico 2026-12-06: "Show single best option for each champ build style"); a
      // played variant is its own tab (Nico 2026-12-06, "Own playstyle tab"), told apart by its own key
      const names = order.map((i) => variantTabKey(p.builds[i], shown[i]));
      const plain = order.filter((i, k) => k > 0 && !(p.recommended === null && i === buildTabStyles(p).mostPlayed));
      const plainNames = plain.map((i) => variantTabKey(p.builds[i], shown[i]));
      if (plainNames.some((n) => names.filter((m) => m === n).length > 1)) out.push(`${a}: repeated ${names}`);
      return out;
    });
    expect(bad).toEqual([]);
  });

  it("Ornn has one tank tab and Mayhem's own items have roles", () => {
    const p = championPage("Ornn");
    if (p) {
      const { order, shown } = buildTabStyles(p);
      expect(order.filter((i) => shown[i] === "tank").length).toBeLessThanOrEqual(1);
      expect(order.filter((i) => shown[i] === "fighter").length).toBe(0);
    }
    for (const id of [6697, 126697, 3430, 4011]) expect(styleRoles(id).length).toBeGreaterThan(0);
  });
}, 600000);
