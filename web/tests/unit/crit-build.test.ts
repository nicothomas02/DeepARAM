// The champion page's crit picker (lib/crit-build.ts, lib/champion-build.ts): bonus crit from augments and Stat Anvils
// re-plans the card's path with the shared build engine, from a per-champion cut of the apps' feeds.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as whyGET } from "@/app/data/why-best.json/route";
import { GET as mechGET } from "@/app/data/mechanism-profiles.json/route";
import { CRIT_AUGMENTS, itemId, plan, type Kinds, type OverlayChamp, type Picks, type Profiles, type WhyData } from "@/lib/engine/build-engine";
import { championBuildData } from "@/lib/champion-build";
import { critPath, styleChamp } from "@/lib/crit-build";
import { ANVIL_CRIT, AUGMENT_CRIT, critOf, critPool } from "@/lib/crit-amounts";
import { buildOrder, championPage, type ItemRow } from "@/lib/champion-page";
import { cardBuyOrder, firstBuyOrder } from "@/lib/engine/first-buys";
import { championAliases } from "@/lib/champions";

// Each feed builds synchronously for seconds (overlay and augment picks about 10 s each locally, 1.7x that on CI). Loaded
// back to back they ran as one block past vitest's 60 s RPC limit ("Timeout calling onTaskUpdate") with every test
// green, so hand the worker its event loop back before and after each one.
const tick = () => new Promise((r) => setImmediate(r));
const once = (get: () => Response) => { let p: Promise<unknown> | null = null; return () => (p ??= (async () => { await tick(); const j = await get().json(); await tick(); return j; })()); };
const overlayJSON = once(overlayGET), kindsJSON = once(kindsGET), picksJSON = once(picksGET), whyJSON = once(whyGET), mechJSON = once(mechGET);
const ids = (path: { icon: string | null }[]) => path.map((x) => itemId(x.icon));

// The card's path as the page draws it (app/champions/[alias]/page.tsx buildPlan): a first-buy lead, the core in
// buying order, then the full build's later picks.
const cardPath = (core: ItemRow) => {
  const all = firstBuyOrder([...buildOrder(core), ...(core.full ?? []).map((r) => r.items[0])]);
  const lead = (core.full ?? []).some((r) => r.items[0] === all[0]) ? all[0] : undefined;
  return [...(lead !== undefined ? [lead] : []), ...cardBuyOrder(buildOrder(core), (i) => i === core.boots), ...(core.full ?? []).map((r) => r.items[0]).filter((i) => i !== lead)].map((i) => i % 10000);
};

/** The card's items for a champion's tab, as the page passes them to the picker. */
const card = (alias: string, tab: number | null = null) => {
  const p = championPage(alias)!;
  const core = tab === null ? p.core[0] : p.builds[tab].core!;
  return cardPath(core).map((id) => ({ id, name: "" }));
};

// Hand the worker back its event loop between champions. Tests that never await run back to back as one synchronous
// block, and past 60 s (this file on CI) vitest's RPC times out ("Timeout calling onTaskUpdate") with every test green.
const breathe = () => new Promise((r) => setImmediate(r));

describe("crit amounts", () => {
  it("each crit augment's crit is the simulator's, for every augment the engine counts as a crit augment", () => {
    const sim = JSON.parse(readFileSync(join(process.cwd(), "..", "simulator", "data", "augments.json"), "utf8")) as { augments: Record<string, { id: number; stats?: { crit?: number } }> };
    const fromSim = Object.fromEntries(Object.values(sim.augments).filter((a) => a.stats?.crit).map((a) => [a.id, a.stats!.crit!]));
    expect(AUGMENT_CRIT).toEqual(fromSim);
    expect(Object.keys(AUGMENT_CRIT).map(Number).sort()).toEqual([...CRIT_AUGMENTS].sort());
  });

  it("adds augments and Silver (8%) and Gold (25%) crit shards", () => {
    expect(ANVIL_CRIT).toEqual({ silver: 0.08, gold: 0.25 });
    expect(critOf([1047, 2009], 1, 2)).toBeCloseTo(0.5 + 0.25 + 0.08 + 0.5);
    expect(critOf([], 0, 0)).toBe(0);
    expect(critPool([1047, 9999, 1048, 3001])).toEqual([1047, 1048]);
  });
});

describe("per-champion engine inputs", () => {
  it("plan the same as the apps' full feeds", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const kinds = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, why = (await whyJSON()) as WhyData, profiles = (await mechJSON()) as Profiles;
    for (const alias of ["Caitlyn", "Jinx", "Yunara", "Draven", "Tristana", "Kalista", "Ashe"]) {
      await breathe();
      const d = championBuildData(alias)!;
      const full = champs.find((c) => c.id === alias)!;
      expect(d.champ).toEqual(full);
      for (const [taken, crit, anvil] of [[[], 0, 0], [[1047], 0.5, 0], [[], 0.5, 0.5], [[1048, 2009], 0.66, 0.16]] as [number[], number, number][]) {
        const game = { champ: alias, items: [], ...(crit ? { stats: [crit], anvilCrit: anvil } : {}) };
        const a = plan({ champ: full, kinds, picks, fit: null, game, taken, why, profiles });
        const b = plan({ champ: d.champ, kinds: d.kinds, picks: d.picks, fit: null, game, taken, why: d.why, profiles: d.profiles });
        expect(b.path, `${alias} ${taken}`).toEqual(a.path);
        expect(b.rules).toEqual(a.rules);
      }
    }
  }, 120_000);

  it("with no bonus crit, the engine's path is the card's path, for every champion and build tab", async () => {
    let tabs = 0;
    for (const alias of championAliases()) {
      await breathe();
      const p = championPage(alias), d = championBuildData(alias);
      if (!p || !d) continue;
      // the apps' tabs: played styles are page tabs only, listed last (Nico 2026-12-05), unless one took the default
      // (styleContender, Nico 2026-12-11)
      const tabsOf = p.builds.filter((b) => !b.played || b.contends);
      // The apps start from the page's Recommended path, in its style's tab (quick-build.ts, Nico 2026-12-14)
      const rec = p.recommended;
      const cores = tabsOf.length > 1 ? tabsOf.map((b, i) => [rec && b.style === rec.style ? rec.core : b.core, i] as const) : [[rec?.core ?? p.core[0], null] as const];
      for (const [core, tab] of cores) {
        if (!core) continue;
        const champ = styleChamp(d.champ, tab);
        const run = (taken: number[]) => plan({ champ, kinds: d.kinds, picks: d.picks, fit: null, game: { champ: alias, items: [] }, taken, why: d.why, profiles: d.profiles });
        const r = run([]);
        // A magic kit's crit tab waits for a crit augment (jgCrit: Sylas's Infinity Edge tab): the picker's diff is
        // against the card, and with Jeweled Gauntlet the engine plans the card's crit build, but for the swaps it makes
        // for Jeweled Gauntlet itself, each in the place of the item it replaces (Katarina's crit tab: 74% of Jeweled
        // Gauntlet holders build Infinity Edge, 48% without it, so it takes Maw of Malmortius's place; 2026-12-05)
        if (r.rules.includes("jgCrit")) {
          const jg = run([1048]);
          // A swap takes the slot its buyers usually buy it in (swapsInPath, Nico 2026-11-28), so it can sit ahead of the
          // item it replaces: the card's other items keep the card's order, and the swaps replace exactly the items they
          // name (2026-12-08 data: Bard's crit tab, Infinity Edge in 5th ahead of Blade of the Ruined King for 6th Lich Bane).
          const sw = jg.swaps.filter((s) => s.kind === "augment" && s.replaces).map((s) => [itemId(s.item.icon), itemId(s.replaces!.icon)] as const);
          const added = new Set(sw.map(([i]) => i)), gone = new Set(sw.map(([, r]) => r)), cardIds = cardPath(core);
          expect(ids(jg.path).filter((i) => !added.has(i)), `${alias} tab ${tab} with Jeweled Gauntlet`).toEqual(cardIds.filter((i) => !gone.has(i)));
          expect(cardIds.filter((i) => gone.has(i)).length, `${alias} tab ${tab}: every swap replaces a card item`).toBe(gone.size);
          expect(ids(jg.path).filter((i) => added.has(i)).length, `${alias} tab ${tab}: every swap is in the path`).toBe(added.size);
        }
        else expect(ids(r.path), `${alias} tab ${tab}`).toEqual(cardPath(core));
        tabs++;
      }
    }
    expect(tabs).toBeGreaterThan(150);
  }, 240_000);
});

describe("crit path", () => {
  it("is null with no bonus crit", () => {
    expect(critPath(championBuildData("Caitlyn")!, null, card("Caitlyn"), [], 0, 0)).toBeNull();
  });

  it("Draven with It's Critical keeps his crit core past 100%; only a later crit item can give way, where the swap pays", () => {
    // Caitlyn was this case until the 2026-12-24 card swaps (research/card-slots/new-swaps: Voltaic Cyclosword for
    // Infinity Edge, Edge of Night for Lord Dominik's) left her two crit items, so It's Critical takes her to 100% at most.
    // Draven: the path his page opens on (Recommended, else the card core); the apps plan from that one too
    const d = championBuildData("Draven")!;
    const p = championPage("Draven")!;
    const path = cardPath(p.recommended?.core ?? p.core[0]).map((id) => ({ id, name: "" }));
    const slots = critPath(d, null, path, [1047], 0, 0)!;
    const isCrit = (id: number) => (d.kinds.items[String(id)] ?? []).includes("crit");
    // every swap is a cap swap of a crit item past 100% (critOvercapWorth: the simulator has the swap ahead there)
    const swapped = slots.filter((s) => s.was);
    expect(swapped.length).toBeGreaterThan(0);
    expect(swapped.every((s) => s.cap && isCrit(s.was!.id))).toBe(true);
    expect(slots.map((s) => (s.was ? s.was.id : s.id) % 10000)).toEqual(path.map((c) => c.id));
    // every crit item that lands past 100% (50% + 25% for each crit item ahead of it) stays or is that cap swap (Lord
    // Dominik's until the 2026-12-26 card swaps gave his slot to Hexoptics C44, another crit item)
    let ahead = 0;
    const over: number[] = [];
    for (const c of path) {
      if (!isCrit(c.id)) continue;
      if (0.5 + 0.25 * ahead >= 0.995) over.push(c.id);
      ahead++;
    }
    expect(over.length).toBeGreaterThan(0);
    expect(slots.filter((s) => s.kept || s.cap).map((s) => (s.was ? s.was.id : s.id) % 10000)).toEqual(over);
    // with two Gold shards more, the earlier crit items land past 100% too. Past 100% live crit the champion's own games
    // decide (critOvercapData, #1500; critFourthData: Draven's 4-crit full builds trail his 3-crit ones, so the
    // simulator's overcap table no longer holds them): each gives way, as a cap swap, to a non-crit later option; the
    // non-crit items stay where they were
    const more = critPath(d, null, path, [1047], 0, 2)!;
    const moreSwaps = more.filter((s) => s.was);
    expect(moreSwaps.every((s) => s.cap && isCrit(s.was!.id) && !isCrit(s.id % 10000))).toBe(true);
    expect(moreSwaps.map((s) => s.was!.id % 10000)).toEqual(expect.arrayContaining(over));
    expect(more.filter((s) => !s.was).map((s) => s.id % 10000)).toEqual(path.filter((c) => !moreSwaps.some((s) => s.was!.id % 10000 === c.id)).map((c) => c.id));
    expect(more.filter((s) => !s.was && isCrit(s.id % 10000) && over.includes(s.id % 10000) && !s.kept)).toEqual([]);
  });

  it("Zeri's Runaan's Hurricane gives way past 100% crit, with It's Critical or with Stat Anvil shards", () => {
    // Yunara was checked here too until the 2026-12-24 card swaps put Hexoptics C44 in her Runaan's place
    // (research/card-slots/new-swaps). Zeri's card has Hexoptics for Lord Dominik's since then: the crit item after
    // Runaan's that lands past 100% stays, its swap losing in the simulator
    const d = championBuildData("Zeri")!;
    expect(card("Zeri").some((c) => c.id === 3085)).toBe(true);
    expect(card("Zeri").some((c) => c.id === 2523)).toBe(true);
    for (const slots of [critPath(d, null, card("Zeri"), [1047], 0, 0)!, critPath(d, null, card("Zeri"), [], 0, 2)!]) {
      const swap = slots.find((s) => s.was);
      expect(swap?.was?.id).toBe(3085);
      expect(swap?.cap).toBe(true);
      expect(slots.map((s) => s.id % 10000)).not.toContain(3085);
      expect(slots.find((s) => s.id % 10000 === 2523)?.kept).toBe(true);
    }
    // one Silver shard (8%) is far from 100%: nothing changes
    expect(critPath(d, null, card("Zeri"), [], 1, 0)!.some((s) => s.was)).toBe(false);
  });
});
