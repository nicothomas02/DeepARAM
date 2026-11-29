import { describe, expect, it } from "vitest";
import { buildOrder, championPage, scoreRows } from "@/lib/champion-page";
import { champList } from "@/lib/champions";
import { itemSituation, itemTier } from "@/lib/items";
import { championAugmentStages } from "@/lib/estimates";
import { boughtForm, MIN_FOLLOWING } from "@/lib/card-score";
import { mustHave } from "@/lib/engine/build-engine";

// Champion page builds: the core shows its boots where they're bought, then the 4th, 5th and 6th item options.
describe("champion page core build", () => {
  const p = championPage("Annie")!;

  it("puts real boots in every core build, where players buy them (game timelines, not the Simulator)", () => {
    expect(p.core.length).toBeGreaterThan(0);
    for (const r of p.core) {
      expect(r.boots).toBeDefined();
      expect(itemTier(r.boots!)).toBe("boots");
      expect(p.itemInfo[r.boots!]?.name).toBeTruthy();
      const order = buildOrder(r);
      expect(order).toHaveLength(r.items.length + 1);
      expect(order.filter((i) => i !== r.boots)).toEqual(r.items);
      // The step comes from players' purchase timelines (data/estimates/boots_slot.json); the Simulator is a fun
      // tool only for now (lib/sim-policy.ts), so it never sets one.
      expect(r.bootsAt).toBe(1);
      expect(order[1]).toBe(r.boots);
    }
  });

  it("orders a row by its boots step, with the boots last when the step isn't known", () => {
    const r = { items: [1, 2, 3], winRate: 0.5, pickRate: 0.1, lift: 0 };
    expect(buildOrder(r)).toEqual([1, 2, 3]);
    expect(buildOrder({ ...r, boots: 9 })).toEqual([1, 2, 3, 9]);
    expect(buildOrder({ ...r, boots: 9, bootsAt: 2 })).toEqual([1, 2, 9, 3]);
    expect(buildOrder({ ...r, boots: 9, bootsAt: 3 })).toEqual([1, 2, 3, 9]);
  });

  it("offers situational legendary items after the core, one row per situation, each tagged right", () => {
    expect(p.situational.length).toBeGreaterThan(0);
    expect(p.situational.length).toBeLessThanOrEqual(5);
    const core = new Set(p.core[0].items);
    expect(new Set(p.situational.map((s) => s.situation)).size).toBe(p.situational.length);
    // Best DeepScore at the top, in each row and across rows (Nico 2026-11-24).
    const top = p.situational.map((s) => s.options[0].deepScore ?? -Infinity);
    expect(top).toEqual([...top].sort((a, b) => b - a));
    for (const s of p.situational) {
      const ds = s.options.map((o) => o.deepScore ?? -Infinity);
      expect(ds).toEqual([...ds].sort((a, b) => b - a));
      expect(s.options.length).toBeGreaterThan(0);
      for (const o of s.options) {
        expect(o.tier).toBe("legendary");
        expect(core.has(o.items[0])).toBe(false);
        expect(itemSituation(o.items[0])).toBe(s.situation);
      }
    }
  });
});

describe("champion augment pick order estimate", () => {
  it("gives each augment shares that sum to 1 and spreads the champion's picks over all four picks", () => {
    const p = championPage("Annie")!;
    const m = championAugmentStages(p.augments);
    expect(m.size).toBe(p.augments.length);
    for (const s of m.values()) {
      expect(s).toHaveLength(4);
      expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
    }
    const perPick = [0, 1, 2, 3].map((i) => p.augments.reduce((t, a) => t + a.pickRate * m.get(a.id)![i], 0));
    for (const v of perPick) expect(Math.abs(v - perPick[0])).toBeLessThan(0.05);
  });
});

// Starters, core builds, later items and rated spell pairs all rank by DeepScore, so a rare high win rate
// doesn't outrank a common, slightly lower one.
describe("DeepScore ranking of build lists", () => {
  it("puts a common solid pick above a rare lucky one", () => {
    const ranked = scoreRows([
      { id: "rare", winRate: 0.7, pickRate: 0.002 },
      { id: "solid", winRate: 0.56, pickRate: 0.4 },
      { id: "weak", winRate: 0.48, pickRate: 0.3 },
    ]);
    expect(ranked.map((r) => r.id)).toEqual(["solid", "rare", "weak"]);
  });

  it("ranks every list on the champion page best DeepScore first (cores: among those with a real following)", () => {
    const p = championPage("Annie")!;
    const top = Math.max(...p.core.map((r) => r.pickRate));
    const followedCores = p.core.filter((r) => r.pickRate >= MIN_FOLLOWING * top);
    expect(p.core.slice(0, followedCores.length)).toEqual(followedCores);
    const scores = followedCores.map((r) => r.deepScore!);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    // Starting items come in up to six groups (with a real following or not; each split into build into the first
    // core item, into the build, the rest), each best DeepScore first.
    const starts = p.starting.map((r) => r.deepScore!);
    expect(starts.filter((x, i) => i > 0 && x > starts[i - 1]).length).toBeLessThanOrEqual(5);
  });

  it("builds Yasuo's core from his best real build that holds every must-have, with a start that builds into it", () => {
    const p = championPage("Yasuo")!;
    // build first (2026-11-28): the core is the most played core inside his best real six-item build (DeepScore, with a
    // following) holding every must-have (Rite of Ruin, Blade of the Ruined King: held at game end by 50%+ of players).
    // Which near-tied build wins moves with the daily numbers (2026-11-29: Yun Tal, Rite of Ruin, Death's Dance, his
    // most played core; 2026-11-28: Rite of Ruin, BotRK, Infinity Edge), so the test checks the rule, not the items.
    const must = [...mustHave("Yasuo")].map(boughtForm);
    expect(must).toEqual(expect.arrayContaining([3430, 3153]));
    const core = p.core[0].items.map(boughtForm);
    expect(core).toContain(3430);
    const holds = (r: { items: number[] }, ids: number[]) => ids.every((i) => r.items.some((j) => boughtForm(j) === i));
    expect(p.full.some((r) => holds(r, must) && holds(r, core))).toBe(true);
    // it is a real buying order players follow, not a made-up one
    expect(p.core.slice(1).some((r) => r.items.map(boughtForm).join() === core.join())).toBe(true);
    expect(p.cardStart?.items).toEqual(expect.arrayContaining([1018]));
  });

  it("matches tear cores to six-item builds by the form players end with (Ryze: Archangel's Staff = Seraph's Embrace)", () => {
    // build first (2026-11-28): six-item builds list Seraph's Embrace, cores Archangel's Staff; the same item
    // (which near-tied build leads moves with the daily numbers, so check the matching, not the day's core)
    const ryze = championPage("Ryze")!;
    const holds = (r: { items: number[] }, ids: number[]) => ids.every((i) => r.items.some((j) => boughtForm(j) === boughtForm(i)));
    // cores list the bought form (Archangel's Staff), never the one it turns into
    expect(ryze.core.some((r) => r.items.some((i) => i % 10000 === 3003))).toBe(true);
    expect(ryze.core.every((r) => r.items.every((i) => i % 10000 !== 3040))).toBe(true);
    // ...and match six-item builds that list Seraph's Embrace (the feed listed Seraph's until 2026-11-28, Archangel's since)
    expect(boughtForm(3040)).toBe(3003);
    const archangelCore = ryze.core.find((r) => r.items.some((i) => i % 10000 === 3003))!;
    expect(ryze.full.some((r) => holds(r, archangelCore.items.filter((i) => itemTier(i) !== "boots")))).toBe(true);
    expect(holds({ items: [3040, 6657, 3089] }, archangelCore.items.filter((i) => [3003, 6657, 3089].includes(i % 10000)))).toBe(true);
    expect(ryze.full.some((r) => holds(r, ryze.core[0].items))).toBe(true);
    const p = championPage("Kassadin")!;
    expect(p.coreFromEarlier).toBe(true);
    // Kassadin's best real build holding his must-haves (Rod of Ages, Malignance) has no Tear item
    expect(p.core[0].items.map((i) => i % 10000)).toEqual(expect.arrayContaining([6657]));
    // Annie's earlier cores are still backed by today's six-item builds, so they stay too (see the Yunara case).
    expect(championPage("Annie")!.coreFromEarlier).toBe(true);
  });

  it("keeps the item bought first that six-item builds rank low (Yunara: Yun Tal first, Nico 2026-11-21)", () => {
    const p = championPage("Yunara")!;
    expect(p.coreFromEarlier).toBe(true);
    // Since 2026-11-28 the cores are AramHex's real buying orders (newest patch with its own), so a Yun Tal-first core
    // keeps Yun Tal first; DeepScore picks between real orders (Kraken Slayer first is one too).
    expect(p.core.some((r) => r.items[0] % 10000 === 3032)).toBe(true);
    expect(p.core.every((r) => (r.games ?? 0) > 0)).toBe(true);
  });
});

// Build styles on the card (Nico 2026-11-21: crit vs AP Ashe, everything follows the build, best DeepScore first).
describe("every build style's path", () => {
  it("never plans more than six items (crit Bel'Veth had its 3-item core, boots and 3 later items)", async () => {
    const { champList } = await import("@/lib/champions");
    const size = (c: { items: number[]; boots?: number; rest?: number[] }) => c.items.length + (c.boots !== undefined ? 1 : 0) + (c.rest?.length ?? 0);
    for (const { id } of champList()) for (const b of championPage(id)!.builds) expect(size(b.core), `${id} ${b.style}`).toBeLessThanOrEqual(6);
  });
  // Champion study 2026-11-28: the feed lists a champion's top two or three 3-item cores, so a style's share among
  // them showed AP Ezreal at 93% (41% of his typed buys are AP) and crit Ashe at 8%. Shares come from buys now.
  it("shares a champion's games between its builds as its players buy them", async () => {
    const { champList } = await import("@/lib/champions");
    for (const { id } of champList()) {
      const regular = championPage(id)!.builds.filter((b) => !b.niche);
      expect(regular.reduce((t, b) => t + b.share, 0), id).toBeLessThanOrEqual(1.01);
    }
    const ez = championPage("Ezreal")!.builds;
    const ap = ez.find((b) => b.style === "ap");
    if (ap) expect(ap.share).toBeLessThan(0.7);
  });
});

describe("champion card builds by style", () => {
  it("labels the card's own core with a style it shares items with (Gnar's Heartsteel core is tank, not AP)", () => {
    const gnar = championPage("Gnar")!;
    const main = gnar.builds.find((b) => b.main);
    if (main && main.core.items.some((i) => i % 10000 === 3084)) expect(main.style).toBe("tank");
    for (const { id } of champList()) {
      const p = championPage(id);
      const m = p?.builds.find((b) => b.main);
      if (!p || !m) continue;
      // the main build's items are the card's core (the style row only lends its label)
      expect(m.core.items, id).toEqual(p.core[0].items);
    }
  });

  it("gives Ashe a crit and an AP build, best DeepScore first, each with its own core", () => {
    const p = championPage("Ashe")!;
    const styles = p.builds.map((b) => b.style);
    expect(styles).toEqual(expect.arrayContaining(["crit", "ap"]));
    // The usual builds best DeepScore first; niche builds (Nico 2026-11-24) after them, never the default.
    const scores = p.builds.filter((b) => !b.niche).map((b) => b.deepScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    const niche = p.builds.findIndex((b) => b.niche);
    if (niche >= 0) expect(p.builds.slice(niche).every((b) => b.niche)).toBe(true);
    expect(p.builds[0].niche).toBeFalsy();
    expect(p.builds.filter((b) => b.main)).toHaveLength(1);
    const crit = p.builds.find((b) => b.style === "crit")!;
    expect(crit.core.items.map((i) => i % 10000)).toEqual(expect.arrayContaining([3031]));
    expect(new Set(p.builds.map((b) => b.core.items.join())).size).toBe(p.builds.length);
    for (const b of p.builds) for (const i of b.core.items) expect(p.itemInfo[i]?.name).toBeTruthy();
  });

  it("adds niche builds after the usual ones: enchanter Orianna (Nico 2026-11-24)", () => {
    const p = championPage("Orianna")!;
    const ench = p.builds.find((b) => b.style === "enchanter");
    expect(ench?.niche).toBe(true);
    expect(ench!.share).toBeLessThan(0.05);
    expect(p.builds[0].niche).toBeFalsy();
  });

  it("has no build tabs for a one-style champion", () => {
    expect(championPage("Annie")!.builds).toEqual([]);
  });

  // Champion review 2026-11-28: tank Pantheon (Heartsteel + Warmog's + Overlord's) is one of AramHex's top cores but
  // wasn't in the feed's, and a 0.5% crit core counted as 8% of his games.
  it("builds styles from AramHex's top cores too, sized by legendary buys, with their own cores' games", () => {
    const pantheon = championPage("Pantheon")!;
    expect(pantheon.builds.map((b) => b.style)).toContain("tank");
    const tank = pantheon.builds.find((b) => b.style === "tank")!;
    expect(tank.core.items.map((i) => i % 10000)).toEqual(expect.arrayContaining([3084, 3083]));
    // AramHex's top three are all AP on Miss Fortune; her crit build (a quarter of her legendary buys) stays
    expect(championPage("MissFortune")!.builds.map((b) => b.style)).toEqual(expect.arrayContaining(["ap", "crit"]));
    const crit = pantheon.builds.find((b) => b.style === "crit")!;
    expect(crit.games).toBeLessThan(50000);
  });
});

// Build lists with real games (Nico 2026-11-21): popularity adds certainty, never score by itself.
describe("DeepScore with real games", () => {
  it("doesn't rank a popular row above an equally winning rare one, and still trusts a big sample", () => {
    const ranked = scoreRows([
      { id: "popular", winRate: 0.52, pickRate: 0.5, games: 50000 },
      { id: "rare", winRate: 0.52, pickRate: 0.05, games: 5000 },
      { id: "lucky", winRate: 0.7, pickRate: 0.0005, games: 50 },
      { id: "weak", winRate: 0.47, pickRate: 0.3, games: 30000 },
    ]);
    const ds = Object.fromEntries(ranked.map((r) => [r.id, r.deepScore!]));
    expect(Math.abs(ds.popular - ds.rare)).toBeLessThanOrEqual(3);
    expect(ds.weak).toBeLessThan(ds.rare);
  });
});


describe("card boots", () => {
  it("takes the best-scoring boots among those with a real following alongside the core", () => {
    // Zeri: Berserker's Greaves are paired more often, but Gluttonous Greaves have a real following and score higher.
    const p = championPage("Zeri")!;
    const name = (i: number | undefined) => (i === undefined ? undefined : p.itemInfo[i]?.name);
    expect(name(p.core[0].boots)).toBe("Gluttonous Greaves");
    // Nico 2026-11-21: an overlooked starter with enough games can lead (Long Sword + Guardian's Blade on Zeri).
    expect(p.cardStart?.items.map(name)).toContain("Guardian's Blade");
    for (const alias of ["Ashe", "Yunara", "Alistar"]) {
      const c = championPage(alias)!;
      if (!c.boots.length || c.core[0]?.boots === undefined) continue;
      expect(c.boots.some((b) => b.items[0] === c.core[0].boots)).toBe(true);
    }
  });
});

describe("boot starts (Nico 2026-11-24: allow boots as starting items)", () => {
  it("lists the archive's boot start the feed lacks, estimated, ranked by DeepScore", () => {
    const p = championPage("Yasuo")!;
    const boot = p.starting.find((r) => r.items.includes(3006));
    expect(boot?.estimated).toBe(true);
    expect(boot?.deepScore).toBeTypeOf("number");
    // A feed start that already holds boots isn't doubled: no two starts list the same items. (Kalista's feed had
    // Dagger + Berserker's Greaves until the 2026-11-26 refresh; now only the archive has it, so it shows estimated.)
    for (const a of ["Yasuo", "Kalista", "Zeri", "Jinx"]) {
      const keys = championPage(a)!.starting.map((r) => [...r.items].sort((x, y) => x - y).join("+"));
      expect(new Set(keys).size, a).toBe(keys.length);
    }
  }, 120000);

  it("shows an augment's item tip only where the champion's players build its damage type", () => {
    // Dual Wield -> Blade of the Ruined King (AD) is a tip on Lulu (AD in about a quarter of her legendaries), not on
    // Orianna or Ahri, who build AD in under 1%
    const tip = (c: string) => championPage(c)!.augmentSwaps.some((s) => s.item === 3153 && s.augments.includes(1225));
    expect(tip("Orianna")).toBe(false);
    expect(tip("Ahri")).toBe(false);
    expect(championPage("Lulu")!.typeShare.ad).toBeGreaterThan(0.03);
  }, 120000);
});
