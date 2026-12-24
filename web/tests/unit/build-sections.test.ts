import { describe, expect, it } from "vitest";
import { itemFitsStyle, rowsOfStyle, startsOfBuild } from "@/lib/build-sections";

// A champion page's lower sections follow the open build tab (components/champion/FollowBuild.tsx; Nico 2026-12-24:
// "AP Zeri still shows regular items when scrolling down"): a tab keeps the rows its style's players build, and with
// none the page says so instead of showing the default build's rows. Made-up items and roles: the rule is generic.
const ROLES: Record<number, string[]> = {
  1: ["crit"],
  2: ["crit"],
  3: ["crit"],
  4: ["ap"],
  5: ["ap"],
  6: ["ap", "tank"],
  7: ["tank"],
  8: [],
};
const rolesOf = (id: number) => ROLES[id] ?? [];

describe("rowsOfStyle", () => {
  const crit = { items: [1, 2, 3] };
  const ap = { items: [4, 5, 6] };
  const mixed = { items: [1, 4, 7] };
  it("keeps the rows whose items read as the tab's style", () => {
    expect(rowsOfStyle([crit, ap, mixed], "crit", rolesOf)).toEqual([crit]);
    expect(rowsOfStyle([crit, ap, mixed], "ap", rolesOf)).toEqual([ap]);
  });
  it("finds nothing for a style no row is built for (the page then says so)", () => {
    expect(rowsOfStyle([crit, mixed], "ap", rolesOf)).toEqual([]);
    expect(rowsOfStyle([crit, ap], "lethality", rolesOf)).toEqual([]);
  });
  it("counts a six-item row's later picks, and an upgraded item as its base", () => {
    const later = { items: [1, 4, 8], full: [{ items: [5] }, { items: [10006] }] };
    expect(rowsOfStyle([later], "ap", rolesOf)).toEqual([later]);
  });
  it("keeps nothing for a tab without a style", () => expect(rowsOfStyle([crit], null, rolesOf)).toEqual([]));
});

describe("itemFitsStyle", () => {
  it("is true for an item of the style, tank and enchanter included", () => {
    expect(itemFitsStyle(4, "ap", rolesOf)).toBe(true);
    expect(itemFitsStyle(7, "tank", rolesOf)).toBe(true);
    expect(itemFitsStyle(10004, "ap", rolesOf)).toBe(true);
  });
  it("is false for another style's item or no style", () => {
    expect(itemFitsStyle(1, "ap", rolesOf)).toBe(false);
    expect(itemFitsStyle(8, "crit", rolesOf)).toBe(false);
    expect(itemFitsStyle(4, undefined, rolesOf)).toBe(false);
  });
});

describe("startsOfBuild", () => {
  const a = { items: [1, 2], pickRate: 0.3 };
  const b = { items: [3], pickRate: 0.1 };
  it("keeps the listed starter rows holding the build's own start, in any order", () => {
    expect(startsOfBuild([a, b], { items: [2, 1] })).toEqual([a]);
  });
  it("has none where no listed row holds the build's start (an estimated start has no numbers to list)", () => {
    expect(startsOfBuild([a, b], { items: [7] })).toEqual([]);
  });
  it("has none where the build's start row has no picks behind it (estimated)", () => {
    expect(startsOfBuild([a, { items: [9], pickRate: 0 }], { items: [9] })).toEqual([]);
  });
  it("is empty without a start (a projected tab)", () => {
    expect(startsOfBuild([a, b], null)).toEqual([]);
    expect(startsOfBuild([a, b], { items: [] })).toEqual([]);
  });
});

// With the roles that name the tabs (items.ts labelRoles, as the page passes): Mayhem-only items count, and an item whose
// damage isn't mostly ability power (Wit's End) isn't AP, so a section and its tab read items the same way.
describe("with the tab-naming roles", async () => {
  const { labelRoles } = await import("@/lib/items");
  it("counts Mayhem-only items toward their style", () => {
    expect(itemFitsStyle(126697, "lethality", labelRoles)).toBe(true); // Hubris
    expect(itemFitsStyle(123430, "ap", labelRoles)).toBe(true); // Rite of Ruin
  });
  it("keeps Wit's End out of AP and Nashor's Tooth in", () => {
    expect(itemFitsStyle(3091, "ap", labelRoles)).toBe(false);
    expect(itemFitsStyle(3115, "ap", labelRoles)).toBe(true);
  });
});
