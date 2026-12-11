import { describe, expect, it } from "vitest";
import { buildTabStyles, championPage } from "@/lib/champion-page";
import { champList } from "@/lib/champions";
import { shownTabs, tabShares } from "@/lib/tab-shares";

// The champion card's build tabs' play shares (Nico 2026-12-11: "adding build tabs is over 100% play rate"): each tab
// reads its displayed style's share of the champion's legendary buys, so they add up to at most 100% with "Other".
const tabsOf = (alias: string) => {
  const p = championPage(alias);
  if (!p || p.builds.length < 2) return null;
  const t = buildTabStyles(p);
  return {
    p,
    tabs: t.order.map((i) => {
      const b = p.builds[i];
      return { key: `${b.style}-${i}`, style: t.shown[i] ?? b.style, variant: b.variant && b.base ? { base: b.base, share: b.share } : undefined };
    }),
  };
};

describe("build tab shares", () => {
  it("no champion's tabs add up to over 100%", () => {
    const over: string[] = [];
    for (const c of champList()) {
      const x = tabsOf(c.id);
      if (!x) continue;
      const { share, other } = tabShares(x.p.styleSplit, x.tabs);
      const sum = Object.values(share).reduce((a, b) => a + b, 0);
      if (sum > 1.005) over.push(`${c.id} ${(sum * 100).toFixed(1)}%`);
      expect(sum + other).toBeGreaterThan(0.99);
      for (const v of Object.values(share)) expect(v).toBeGreaterThanOrEqual(0);
    }
    expect(over).toEqual([]);
  }, 300_000);

  it("gives a tab its displayed style's share (Ornn's card tab reads Tank: most of his buys)", () => {
    const x = tabsOf("Ornn");
    if (!x) return;
    const { share } = tabShares(x.p.styleSplit, x.tabs);
    const tank = x.tabs.find((t) => t.style === "tank")!;
    expect(share[tank.key]).toBeGreaterThan(0.6);
  }, 60_000);

  it("adds a style with no tab to the biggest tab of its kind, and a variant is a slice of its base tab", () => {
    const split = { crit: 0.6, lethality: 0.1, onhit: 0.2, ap: 0.05, tank: 0.05 };
    const { share, other } = tabShares(split, [
      { key: "crit", style: "crit" },
      { key: "onhit", style: "onhit" },
      { key: "onhit-sword", style: "onhit", variant: { base: "onhit", share: 0.05 } },
      { key: "ap", style: "ap" },
      { key: "fun", style: "tank", projected: true },
    ]);
    expect(share.crit).toBeCloseTo(0.7);
    expect(share.onhit).toBeCloseTo(0.15);
    expect(share["onhit-sword"]).toBeCloseTo(0.05);
    expect(share.ap).toBeCloseTo(0.05);
    expect(share.fun).toBeUndefined();
    expect(other).toBeCloseTo(0.05);
  });
});

describe("tabs shown by default", () => {
  const tabs = [
    { key: "crit", share: 0.7 },
    { key: "fighter", share: 0.2 },
    { key: "ap", share: 0.008 },
    { key: "tank", share: 0.05 },
    { key: "fun", projected: true },
  ];
  it("shows the open tab and real tabs at 1% or more; projected and under 1% wait behind See more", () => {
    const { shown, hidden } = shownTabs(tabs, "crit");
    expect([...shown]).toEqual(["crit", "fighter", "tank"]);
    expect(hidden).toBe(2);
  });
  it("always shows the tab the card opens on, even under 1% or projected", () => {
    expect(shownTabs(tabs, "ap").shown.has("ap")).toBe(true);
    expect(shownTabs(tabs, "fun").shown.has("fun")).toBe(true);
  });
  // 2026-12-11 data: 2.4 on average; Trundle shows 6, every one of his styles at 1% or more of his buys.
  it("shows about two tabs on average and at most six over every champion", () => {
    let n = 0, total = 0, most = 0;
    for (const c of champList()) {
      const x = tabsOf(c.id);
      if (!x) continue;
      const { share } = tabShares(x.p.styleSplit, x.tabs);
      const s = shownTabs(x.tabs.map((t) => ({ ...t, share: share[t.key] })), x.tabs[0].key).shown.size;
      n++;
      total += s;
      most = Math.max(most, s);
    }
    expect(total / n).toBeLessThan(3.5);
    expect(most).toBeLessThanOrEqual(6);
  }, 300_000);
});
