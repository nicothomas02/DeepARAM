import { describe, expect, it } from "vitest";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { buildOrder, buildTabStyles, championPage, OWN_ITEM_SHARE, PICK_FLOOR_BUFFER, previousShare, RECOMMENDED_MIN_PICK, recommendedFloor, scoreRows, STYLE_CONTEND_SHARE, situationOffset } from "@/lib/champion-page";
import cardSlotSwaps from "@/data/card-slot-swaps.json";
import championIds from "@/data/champion-ids.json";
import { champList } from "@/lib/champions";
import { itemSituation, itemTier } from "@/lib/items";
import { championAugmentStages } from "@/lib/estimates";
import { canLead, MIN_FOLLOWING } from "@/lib/card-score";
import { readRepoJson } from "@/lib/repo-data";
import coreStrictness from "@/data/core-strictness.json";
import { readRepoJson } from "@/lib/repo-data";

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
/** A champion's cores are AramHex's real buying orders (games on every row), and the page says they are from earlier
 *  games exactly when AramHex carried an earlier patch's cores over to the live one (merge.py core_patch), naming a
 *  patch whose cores are its own. */
function expectRealCores(alias: string, p: NonNullable<ReturnType<typeof championPage>>) {
  const cid = (championIds as Record<string, number>)[alias];
  const raw = readRepoJson<{ aramhex_patch?: string; core_patch?: string; sources?: Record<string, string> }>(`data/cn/builds/${cid}.json`)!;
  expect(raw.sources?.["items.core"], alias).toBe("aramhex");
  expect(p.coreFromEarlier, alias).toBe(!!raw.core_patch);
  if (raw.core_patch) {
    const meta = readRepoJson<{ carried_from_earlier_patch?: string[] }>(`data/aramhex/patches/${raw.core_patch}/meta.json`);
    expect(meta?.carried_from_earlier_patch ?? [], alias).not.toContain("cores");
    const v = (x: string) => x.split(".").map(Number);
    const [a, b] = [v(raw.core_patch), v(raw.aramhex_patch!)];
    expect(a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]), `${alias}: core_patch before the live AramHex patch`).toBe(true);
  }
  expect(p.core.length, alias).toBeGreaterThan(0);
  expect(p.core.every((r) => (r.games ?? 0) > 0), alias).toBe(true);
}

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
    // "a real following" is the page's own rule (canLead, Nico 2026-11-24 "flat sample size minimum"): 1,000+ real games
    // where the cores have counts, else MIN_FOLLOWING of the top one's pick rate. A pick-rate-only filter here broke on the
    // 2026-12-10 data (Annie's 4,012-game core leads on games at 0.36% pick rate).
    const followedCores = p.core.filter(canLead(p.core, MIN_FOLLOWING));
    expect(p.core.slice(0, followedCores.length)).toEqual(followedCores);
    // Build first (2026-11-28): the first core is the one inside the card's build; the others follow best DeepScore first.
    const scores = followedCores.slice(1).map((r) => r.deepScore!);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    // Starting items come in up to six groups (with a real following or not; each split into build into the first
    // core item, into the build, the rest), each best DeepScore first.
    const starts = p.starting.map((r) => r.deepScore!);
    expect(starts.filter((x, i) => i > 0 && x > starts[i - 1]).length).toBeLessThanOrEqual(5);
  });

  it("starts Ashe's Yun Tal build with a start that builds Yun Tal, not one that only goes into later items (startLeadsIn)", () => {
    // Nico 2026-12-24: Dagger + Vampiric Scepter "doesn't match with Yun Tal" (the Scepter only goes into Blade of the
    // Ruined King); B. F. Sword wins as much and is what Yun Tal-first players start with
    const p = championPage("Ashe")!;
    const rec = p.recommended!;
    expect(rec.core.items[0] % 10000).toBe(3032);
    expect(rec.start?.items.map((i) => i % 10000)).not.toContain(1053);
    expect(rec.start?.items.map((i) => i % 10000)).toContain(1038);
  });

  it("takes Yasuo's core from his best real build holding his must-haves, in a real buying order, with a start that builds into it", async () => {
    const p = championPage("Yasuo")!;
    // build first (2026-11-28): the core comes from his best real six-item build holding every must-have, as the most
    // played real buying order inside it. Which order that is moves with the day's data (2026-11-29 refresh: Yun Tal,
    // Rite of Ruin, Death's Dance), and which items are must-haves too: since 2026-11-29 they count holders without
    // augment-driven players, and Blade of the Ruined King (held by 55%, 49% without them) dropped out. So the rule is
    // pinned, not the items: Rite of Ruin, and every must-have core-strictness.json lists.
    const core = p.core[0].items.map((i) => i % 10000);
    expect(p.core[0].games ?? 0).toBeGreaterThan(0);
    expect(core).toContain(3430);
    const path = [...core, ...(p.core[0].full ?? []).map((r) => r.items[0] % 10000)];
    const must = (coreStrictness.champions as Record<string, { must: number[] }>).Yasuo.must;
    expect(must).toContain(3430);
    // a card slot swap that passed the real-data gates may take a must-have's place (2026-12-26: Phantom Dancer for Blade
    // of the Ruined King, Nico's card "Ship the 43 that keep style"); the must-have then shows as its replacement
    const swaps = (cardSlotSwaps.champions as Record<string, Record<string, number>>)[String((championIds as Record<string, number>).Yasuo)] ?? {};
    expect(path).toEqual(expect.arrayContaining(must.map((m) => (path.includes(m % 10000) ? m % 10000 : (swaps[String(m % 10000)] ?? m) % 10000))));
    expect(new Set(path).size).toBe(path.length);
    // The start builds into the card. Which start leads moves with the day's data (Cloak of Agility, then Long Sword +
    // Berserker's Greaves, then since the 12-27 stats B. F. Sword for Yun Tal), so the rule is pinned: each of its items
    // is the card's boots or a part of a card item.
    const { recipes } = (await kindsGET().json()) as { recipes: Record<string, [string, number, number[]]> };
    const parts = (i: number): number[] => [i, ...(recipes[String(i)]?.[2] ?? []).flatMap((c) => parts(c % 10000))];
    const card = new Set([...path, (p.core[0].boots ?? 0) % 10000].flatMap(parts));
    expect(p.cardStart?.items.length).toBeGreaterThan(0);
    expect(p.cardStart!.items.filter((i) => !card.has(i % 10000))).toEqual([]);
  });

  it("matches tear cores to six-item builds by the form players end with (Ryze: Archangel's Staff = Seraph's Embrace)", () => {
    // build first (2026-11-28): six-item builds list Seraph's Embrace, cores Archangel's Staff; the same item. Pinned
    // as the rule, not Ryze's items: since 2026-11-29 builds score without augment-driven players (Overflow drives 54%
    // of Ryze's Archangel's), and his card may lead with his Rod of Ages + Cosmic Drive build instead.
    const ryze = championPage("Ryze")!;
    expect(ryze.core[0].items.map((i) => i % 10000)).toEqual(expect.arrayContaining([6657]));
    // A core lists the Tear item in the form players buy, never the Seraph's Embrace / Muramana it turns into.
    for (const alias of ["Ryze", "Ezreal", "Veigar", "Kassadin", "Karthus", "Anivia"]) {
      const c = championPage(alias)?.core[0];
      expect(c?.items.map((i) => i % 10000).filter((i) => i === 3040 || i === 3042) ?? []).toEqual([]);
    }
    // Since 2026-12-02 the cores are AramHex's real buying orders: the live patch's own, or, when AramHex carries an
    // earlier patch's cores over (16.24 seq 26 reuses 16.23's), that patch's own, marked as from earlier games.
    const p = championPage("Kassadin")!;
    expectRealCores("Kassadin", p);
    // Kassadin's best real build holding his must-haves (Rod of Ages, Malignance) has no Tear item
    expect(p.core[0].items.map((i) => i % 10000)).toEqual(expect.arrayContaining([6657]));
    expectRealCores("Annie", championPage("Annie")!);
  });

  it("keeps the item bought first that six-item builds rank low (Yunara: Yun Tal first, Nico 2026-11-21)", () => {
    const p = championPage("Yunara")!;
    // real orders (AramHex's newest own cores since 2026-12-02), flagged from earlier games only when carried over
    expectRealCores("Yunara", p);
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
    // every champion's page builds in turn: 5.4 s on CI (PR #1074), past vitest's 5 s default
  }, 60_000);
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
    // builds every champion's page: past the 5 s default on a busy CI runner (12-05), like the other all-champion tests
  }, 120000);
});

describe("champion card builds by style", () => {
  it("labels the card's own core with a style it shares items with (Gnar's Heartsteel core is tank, not AP)", () => {
    const gnar = championPage("Gnar")!;
    // a Heartsteel core is never labeled AP. Since the 2026-12-12 common-item card swaps his fighter core swaps Trinity
    // Force for Heartsteel (Heartsteel, Black Cleaver, Death's Dance: fighter), so the tank label is checked on the core
    // of his tank build, which holds Heartsteel with his tank items
    const hs = gnar.builds.filter((b) => b.core.items.some((i) => i % 10000 === 3084));
    expect(hs.length).toBeGreaterThan(0);
    for (const b of hs) expect(b.style).not.toBe("ap");
    expect(hs.some((b) => b.style === "tank")).toBe(true);
    for (const { id } of champList()) {
      const p = championPage(id);
      const m = p?.builds.find((b) => b.main);
      if (!p || !m) continue;
      // the main build's items are the card's core (the style row only lends its label)
      expect(m.core.items, id).toEqual(p.core[0].items);
    }
    // builds every champion's page: 3.8 s alone here, past the 5 s default on a busy CI runner (#1076, 12-05)
  }, 120000);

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

  // Annie had none until the 2026-11-29 niche refresh found an enchanter build on her (Moonstone, Staff, 2,330 games).
  it("has no build tabs for a one-style champion", () => {
    expect(championPage("Ahri")!.builds).toEqual([]);
  });

  // Champion review 2026-11-28: tank Pantheon (Heartsteel + Warmog's + Overlord's) is one of AramHex's top cores but
  // wasn't in the feed's, and a 0.5% crit core counted as 8% of his games.
  it("builds styles from AramHex's top cores too, sized by legendary buys, with their own cores' games", () => {
    // (Pantheon's tank core left AramHex's top three on 2026-12-02; his lethality build now leads with one of them.)
    const pantheon = championPage("Pantheon")!;
    const key = (items: number[]) => items.map((i) => i % 10000).sort((a, b) => a - b).join(",");
    const top = new Set(pantheon.core.map((r) => key(r.items)));
    expect(pantheon.builds.some((b) => top.has(key(b.core.items)))).toBe(true);
    expect(pantheon.builds.length).toBeGreaterThanOrEqual(2);
    // AramHex's top three are all AP on Miss Fortune; her crit build (a quarter of her legendary buys) stays
    expect(championPage("MissFortune")!.builds.map((b) => b.style)).toEqual(expect.arrayContaining(["ap", "crit"]));
    // Each build carries its own cores' games (a niche crit core once took 8% of all his games). The 2026-12-28 data
    // made Hubris + Opportunity + Lord Dominik's his top core (crit, 233k games), so check against the data, not a fixed cap.
    const own = readRepoJson<{ champions: Record<string, { style: string; games: number }[]> }>("data/estimates/build_archetypes.json")!.champions["80"];
    for (const b of pantheon.builds) {
      const a = own.find((x) => x.style === b.style);
      if (a) expect(b.games).toBe(a.games);
    }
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
  it("the boots veto judges only builds of the card's style, the build it was measured on", () => {
    // Malphite: his card is AP with Sorcerer's Shoes, and the boots veto (measured on that card: damage per fight
    // against Sorcerer's Shoes) dropped every tank pair, so his tank path, the app's default, planned Sorcerer's Shoes.
    // No archived tank Malphite bought them (31 Mercury's Treads, 12 Plated Steelcaps, 0 Sorcerer's Shoes).
    const p = championPage("Malphite")!;
    const tank = p.builds.find((b) => b.style === "tank");
    if (!tank) return;
    const tankBoots = (i: number | undefined) => i !== undefined && ["Plated Steelcaps", "Mercury's Treads"].includes(p.itemInfo[i]?.name ?? "");
    expect(tankBoots(tank.core.boots)).toBe(true);
    if (p.recommended?.style === "tank") expect(tankBoots(p.recommended.core.boots)).toBe(true);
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

// Card slot swaps (Nico 2026-12-04): a later option takes a 5th/6th card slot only where real data and the simulator
// agree (data/card-slot-swaps.json). Since 2026-12-11 (Nico's card "Swap when real + sim agree") rarer items count too,
// and a replacement whose buyers are augment-led doesn't: Irelia's Ravenous Hydra (+4 pts over Wit's End) is half Ultra
// Hydra and Upgrade Ravenous Hydra holders, so it left her card; Xayah's Endless Hunger (+3.6 pts over Bloodthirster,
// +1.5 in the calibrated simulator) took Bloodthirster's place.
describe("card slot swaps", () => {
  it("puts Voltaic Cyclosword on Riven's card in place of Black Cleaver; keeps old swaps whose card item answers an enemy", async () => {
    // the listed swaps themselves (card-slot-swaps.json), independent of the daily data
    const { slotSwaps } = await import("@/lib/champion-page");
    const row = (i: number) => ({ items: [i], winRate: 0.5, pickRate: 0.1, lift: 0 });
    expect(slotSwaps([row(3071), row(3053)], [row(6699)], 92).map((r) => r.items[0])).toEqual([6699, 3053]);
    // Shyvana: Liandry's Torment answers enemy tanks, so the old Overlord's Bloodmail swap stays though an augment
    // drives it (Nico 2026-12-11). Irelia's Ravenous Hydra for Wit's End, the first such case, left in the weekly
    // re-check of 2026-12-23 (research/card-slots/recheck_swaps.py): players buy it 4th, Wit's End 2nd. Illaoi's
    // Unending Despair for Spirit Visage left on 2026-12-24 on the augment screen (pooled over Tank champions) and came
    // back the same day: her own players win more with it in all 8 of her common augment groups on 16.24 and 9 of 9 on
    // 16.23 (aug_groups.py)
    expect(slotSwaps([row(6653), row(3075)], [row(2501)], 102).map((r) => r.items[0])).toEqual([2501, 3075]);
    expect(slotSwaps([row(3065), row(3075)], [row(2502)], 420).map((r) => r.items[0])).toEqual([2502, 3075]);
    // Xayah keeps Bloodthirster: Endless Hunger (1.5% of her games) is under the 2% swap floor (Nico's card 2026-12-11,
    // "Raise the card swap minimum pick rate from 0.5% to 2%?"), though real games and the simulator put it ahead
    expect(slotSwaps([row(3072), row(3053)], [row(2517)], 498).map((r) => r.items[0])).toEqual([3072, 3053]);
    // on the live card: Black Cleaver never stays a pick while Voltaic Cyclosword is one of the card's options
    const c = championPage("Riven")!.core[0] as { full?: { items: number[] }[]; later?: { items: number[] }[] };
    const full = c.full?.map((r) => r.items[0] % 10000) ?? [];
    const options = [...(c.later ?? []), ...(c.full ?? [])].map((r) => r.items[0] % 10000);
    if (options.includes(6699)) expect(full).not.toContain(3071);
  });
  it("leaves a card alone without a listed swap and never doubles an item", async () => {
    const { slotSwaps } = await import("@/lib/champion-page");
    const row = (i: number) => ({ items: [i], winRate: 0.5, pickRate: 0.1, lift: 0 });
    expect(slotSwaps([row(3078), row(3091)], [row(3074)], 0)).toEqual([row(3078), row(3091)]);
    // Irelia's Sterak's Gage -> Terminus swap: Terminus is already a pick, so Sterak's Gage stays
    const irelia = 39;
    const out = slotSwaps([row(3053), row(3302)], [row(3302)], irelia).map((r) => r.items[0]);
    expect(out).toEqual([3053, 3302]);
  });
  it("leaves out only the core swap that clashes with a later item, never the core's other swaps", async () => {
    // Ashe 2026-12-26: Shadowflame, already her 6th item, also was the swap for Imperial Mandate, and that dropped Luden's
    // Echo and Nashor's Tooth from her AP core too, so her crit path took the card's lead over it
    const { clashWith } = await import("@/lib/item-limits");
    const base = (i: number) => i % 10000;
    let kept = 0;
    for (const { id: alias } of champList()) {
      const p = championPage(alias), to = (cardSlotSwaps.champions as Record<string, Record<string, number>>)[String((championIds as Record<string, number>)[alias])];
      if (!p?.core[0] || !to) continue;
      const core = p.core[0].items.map(base), later = (p.core[0].full ?? []).map((r) => base(r.items[0]));
      (p.popular ?? p.core[0]).items.map(base).forEach((i) => {
        const want = to[String(i)];
        if (want === undefined || core.includes(want)) { if (want !== undefined) kept++; return; }
        const others = [...core.filter((x) => x !== i), ...later];
        expect(others.includes(want) || clashWith(want, others) !== undefined, `${alias}: ${i} -> ${want}`).toBe(true);
      });
    }
    expect(kept).toBeGreaterThan(20);
  }, 60_000);
});

describe("recommended card path (Nico 2026-12-04: popular but not good gives way, e.g. Collector to Yun Tal)", () => {
  it("leads with the best DeepScore core and keeps the usual path as Most popular", () => {
    // Caitlyn, not Jinx: since the weekly swap re-check of 2026-12-23 Jinx's card keeps The Collector (Yun Tal's lead
    // over it is under 1 pt + 2 SE on augment-free games) and its Collector core is her best (DeepScore 63 vs 58), so
    // Jinx has no separate Recommended path. Caitlyn neither since the 2026-12-24 card swaps (research/card-slots/new-swaps:
    // Voltaic Cyclosword for Infinity Edge, Edge of Night for Lord Dominik's): her swapped card core is one of her
    // players' real cores and scores at least as high as the Yun Tal core. Lucian: his players' Collector + Infinity
    // Edge core clearly beats his card's Yun Tal core
    const p = championPage("Lucian")!;
    const rec = p.recommended!;
    expect(rec, "Lucian has a recommended path").toBeTruthy();
    expect(rec.core.items.map((i) => i % 10000).sort()).not.toEqual(p.core[0].items.map((i) => i % 10000).sort());
    expect((rec.core.deepScore ?? 0)).toBeGreaterThanOrEqual(p.core[0].deepScore ?? 0);
  });
  it("Most popular shows the core as players build it; Recommended the balanced one the apps use, or a better core", () => {
    // every champion whose card core takes a card slot swap (Xayah's swap, PR 1054). Not one named champion: the weekly
    // re-check moves the swaps (Master Yi's was the example until the 2026-12-26 swaps)
    const swaps = (cardSlotSwaps as { champions: Record<string, Record<string, number>> }).champions;
    const base = (xs: number[]) => xs.map((i) => i % 10000);
    const wrong: string[] = [];
    let seen = 0, balanced = 0;
    for (const alias of Object.keys(championIds)) {
      const own = swaps[String((championIds as Record<string, number>)[alias])];
      const p = own ? championPage(alias) : null;
      if (!p?.popular) continue;
      seen++;
      const real = base(p.popular.items), card = base(p.core[0].items), rec = p.recommended ? base(p.recommended.core.items) : null;
      const out = real.filter((i) => !card.includes(i));
      if (!out.length || !out.every((i) => own[String(i)] && card.includes(own[String(i)] % 10000))) wrong.push(`${alias}: ${real} vs card ${card}`);
      if (!rec) { wrong.push(`${alias}: no Recommended core`); continue; }
      if (p.builds.some((b) => b.contends)) continue; // another style's own path leads there (styleContender)
      // Recommended is the card's balanced core; any other core (the popular one included) leads only by winning more
      if ([...rec].sort().join() === [...card].sort().join()) balanced++;
      else if (p.recommended!.core.winRate <= p.core[0].winRate) wrong.push(`${alias}: Recommended ${rec} wins no more than the card's core`);
    }
    expect(wrong).toEqual([]);
    expect(seen).toBeGreaterThan(10);
    expect(balanced).toBeGreaterThan(seen / 2);
  }, 120_000);
  it("fills its later slots only with items at least 2% of players build (Nico: Mercurial Scimitar is situational)", () => {
    // ...unless a card slot swap put it there: those were vetted offline (real games clearly ahead in that slot and the
    // calibrated simulator agreeing) and need only the own-players bar (Nico's card 2026-12-11, "Swap when real + sim
    // agree": Caitlyn's Randuin's Omen, 0.9%, over Rapid Firecannon)
    const swaps = (cardSlotSwaps as { champions: Record<string, Record<string, number>> }).champions;
    for (const a of ["Jinx", "Caitlyn", "Ahri", "Tristana"]) {
      const rec = championPage(a)?.recommended;
      const swapped = new Set(Object.values(swaps[String((championIds as Record<string, number>)[a])] ?? {}));
      for (const r of rec?.core.full ?? []) expect(r.pickRate, `${a} ${r.items[0]}`).toBeGreaterThanOrEqual(swapped.has(r.items[0] % 10000) ? OWN_ITEM_SHARE : recommendedFloor(a, r.items[0]));
    }
  });
});

describe("items that transform (best-items sweep 2026-12-07: Tear items were on none of 132 champions' lists)", () => {
  const TEAR = [3003, 3004, 3119];
  const listed = (p: NonNullable<ReturnType<typeof championPage>>) => {
    const c = p.core[0];
    return new Set([...c.items, ...(c.full ?? []), ...(c.later ?? [])].map((x) => (typeof x === "number" ? x : x.items[0]) % 10000));
  };

  it("folds a transformed item into the item bought from the game's item data, as the build engine does", async () => {
    const { TRANSFORMED_FROM } = await import("@/lib/engine/build-engine");
    const { boughtForm } = await import("@/lib/card-score");
    const { transformsInto } = await import("@/lib/items");
    const fromData = (await import("@/data/item-transforms.json")).default as Record<string, number>;
    // web/scripts/fetch_item_groups.py writes it from the game's specialRecipe; the engine's hand list must match it
    expect(Object.fromEntries(Object.entries(TRANSFORMED_FROM).map(([k, v]) => [k, v]))).toEqual(fromData);
    for (const [to, from] of Object.entries(fromData)) {
      expect(boughtForm(Number(to))).toBe(from);
      expect(boughtForm(220000 + Number(to))).toBe(from);
    }
    expect(transformsInto(3003)).toBe(3040);
  });

  it("scores Archangel's Staff, Manamune and Winter's Approach from their real games", () => {
    const p = championPage("Ryze")!;
    for (const i of TEAR) expect(p.items.find((r) => r.items[0] % 10000 === i)?.deepScore).toBeTypeOf("number");
  });

  it("lists a Tear item the champion's players build heavily: Kassadin's (85% of games) and Veigar's (45%) Archangel's", () => {
    // Veigar keeps Archangel's Staff; Kassadin's card swaps it for Winter's Approach, also a Tear item, since 2026-12-24
    // (research/card-slots/new-swaps: 10.9% of his games, +1.9 pts in the same buy slot)
    expect(listed(championPage("Veigar")!).has(3003)).toBe(true);
    const kassadin = listed(championPage("Kassadin")!);
    expect(kassadin.has(3003) || kassadin.has(3119)).toBe(true);
  });

  it("never lists one under the own-item bar (1,000 games and 0.5% of the champion's games)", () => {
    for (const a of ["Kassadin", "Veigar", "Ezreal", "Zilean", "MissFortune"]) {
      const p = championPage(a)!;
      for (const r of p.core[0].later ?? []) {
        if (!TEAR.includes(r.items[0] % 10000)) continue;
        expect(r.games ?? 0).toBeGreaterThanOrEqual(1000);
        expect(r.pickRate).toBeGreaterThanOrEqual(0.005);
      }
    }
  });
});

// Nico 2026-12-11 (card "Let well-played styles (5%+ of games) compete for the page default?": "Yes, if items clearly
// lead"): a niche or played style with 5%+ of games whose items win clearly more at the same buy slot takes the default.
describe("a well-played style whose items clearly win more takes the default (styleContender)", () => {
  // Rakan's enchanter style stopped contending after the 2026-12-12 buy-slot refresh (Zeke's median slot moved to 2),
  // and Galio's AP style once his tank card took the live patch's buying order (2026-12-24: Unending Despair before
  // Warmog's, so his AP items meet other items at the same slot), so this case follows Gnar's tank style.
  it("Gnar's tank style is his first tab and Recommended", () => {
    const p = championPage("Gnar")!;
    expect(p.builds[0].style).toBe("tank");
    expect(p.builds[0].contends).toBe(true);
    expect(p.recommended?.core.items).toEqual(p.builds[0].core.items);
    const t = buildTabStyles(p);
    expect(t.recAt).toBe(p.builds.indexOf(p.builds[0]));
  });
  it("a rare style never contends, however much its items win (Lux's enchanter build, under 1% of games)", () => {
    const p = championPage("Lux")!;
    expect(p.builds[0].style).toBe("ap");
    expect(p.builds.some((b) => b.contends)).toBe(false);
  });
  it("a style whose tab scores below the card style's never contends, however its single items lead (Aatrox's tank build)", () => {
    // Nico's card 2026-12-24 "Add the guard"
    const p = championPage("Aatrox")!;
    expect(p.builds.some((b) => b.contends)).toBe(false);
    for (const alias of ["Aatrox", "Gnar", "Karma", "Shaco"]) {
      const q = championPage(alias)!;
      const c = q.builds.find((b) => b.contends);
      const main = q.builds.find((b) => b.main);
      if (c && main) expect(c.deepScore, alias).toBeGreaterThanOrEqual(main.deepScore);
    }
  });
  it("a style whose items its players buy late isn't a style to open with (Zeri: Bloodthirster and Mercurial come 5th in her crit builds)", () => {
    const p = championPage("Zeri")!;
    expect(p.builds.some((b) => b.contends)).toBe(false);
    expect(p.builds[0].style).toBe("crit");
  });
  it("on every champion, at most one style contends, with 5%+ of games and core items each 2%+ of games", () => {
    let n = 0;
    for (const alias of Object.keys(championIds)) {
      const p = championPage(alias);
      if (!p) continue;
      const c = p.builds.filter((b) => b.contends);
      expect(c.length, alias).toBeLessThanOrEqual(1);
      if (!c.length) continue;
      n++;
      expect(p.builds[0], alias).toBe(c[0]);
      expect(c[0].share, alias).toBeGreaterThanOrEqual(STYLE_CONTEND_SHARE);
      for (const i of c[0].core.items) {
        const r = p.items.find((x) => x.items.length === 1 && x.items[0] === i);
        expect(r?.pickRate ?? 0, `${alias} ${i}`).toBeGreaterThanOrEqual(recommendedFloor(alias, i));
      }
    }
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(15);
  }, 240_000);
});

// Nico 2026-12-11: "Why does Irelia build say to go bork last?" The Recommended core must lead the card core by 2 SE
// both with and without augment-driven players (champion-page.ts recommendedOf). Since augment_free.py counts a
// champion's games from heroes.json (items.json counts fewer games, ~60% on Irelia, which had inflated every share
// 1.4-1.7x), her Ravenous Hydra is ~45% augment-driven (was 58%) and its core's lead holds both ways, so which core
// leads is data-dependent; what must hold is that the driven share is still applied.
describe("augment-driven cores", () => {
  const free = readRepoJson<{ champions: Record<string, Record<string, Record<string, [number, number]>>> }>("data/estimates/augment_free.json")!.champions;
  it("still counts Irelia's Ravenous Hydra buyers as largely augment-driven (Ultra Hydra, Upgrade Ravenous Hydra)", () => {
    const [share, points] = free[String(championIds.Irelia)].hold["3074"];
    expect(share).toBeGreaterThan(0.3);
    expect(points).toBeGreaterThan(0.5);
    const p = championPage("Irelia")!;
    const legendaries = buildOrder(p.recommended?.core ?? p.core[0]).filter((i) => itemTier(i) === "legendary");
    expect([3153, 3074]).toContain(legendaries[0] % 10000);
  });

  // Nico 2026-12-11: "Could rod of ages be an augment not considered like mind to matter, overflow, double time?"
  // Pooled over champions, Overloaded barely drives Rod of Ages (1.5x); on Qiyana 4 of her 5 archived buyers held it
  // (12 of 96 players). augment_drivers.py's champion-level test (every augment, Benjamini-Hochberg) catches it.
  it("counts Qiyana's Rod of Ages as mostly augment-driven (champion-level driver: Overloaded)", () => {
    const [share, points] = free[String(championIds.Qiyana)].hold["6657"];
    expect(share).toBeGreaterThan(0.5);
    expect(points).toBeGreaterThan(3);
  });
});

// pickFloorBuffer (hidden-issue sweep 2026-12-14): the 2% floor keeps the side an item was on last patch within 10% of it.
describe("situation offsets", () => {
  it("gives every measured item its selection offset and nothing to the rest", () => {
    const clear = readRepoJson<{ offsets: Record<string, { offset: number }> }>("research/selection-bias/item-situation-offsets-clear.json")!.offsets;
    expect(Object.keys(clear).length).toBeGreaterThan(0);
    for (const [id, o] of Object.entries(clear)) expect(situationOffset(Number(id))).toBe(o.offset);
    // owned forms map to the base item; an unmeasured item gets none
    expect(situationOffset(223165)).toBe(clear["3165"].offset);
    expect(situationOffset(3031)).toBe(0);
  });
});

describe("pick floor buffer", () => {
  it("lets last patch's 2%+ items stay down to 1.8% and asks new ones for 2.2%", () => {
    // Tahm Kench's Heartsteel: held by most of his players every patch
    expect(previousShare("TahmKench", 3084)).toBeGreaterThan(RECOMMENDED_MIN_PICK);
    expect(recommendedFloor("TahmKench", 3084)).toBeCloseTo(RECOMMENDED_MIN_PICK * (1 - PICK_FLOOR_BUFFER), 6);
    // an item his players never held
    expect(recommendedFloor("TahmKench", 3040)).toBeCloseTo(RECOMMENDED_MIN_PICK * (1 + PICK_FLOOR_BUFFER), 6);
    // a champion id works as well as its alias; an unknown champion keeps the plain floor
    expect(recommendedFloor(223, 3084)).toBe(recommendedFloor("TahmKench", 3084));
    expect(recommendedFloor("NotAChampion", 3084)).toBe(RECOMMENDED_MIN_PICK);
  });
});
