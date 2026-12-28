import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { plan, triggers, enemyStats, bootsCost, itemWorth, itemScore, itemId, ownedId, itemRules, HELD_LEAD, HELD_OVER_BOOTS, QUEST_ITEMS, UPGRADES, TYPE_MIN, AUGMENT_ITEMS, CONVERTERS, TYPE_SWITCH, type Fit, type Kinds, type OverlayChamp, type Picks, type Plan, type GameState } from "@/lib/engine/build-engine";
import { clashes, limitIndex, LIFTED_BY } from "@/lib/item-limits";
import breakpointData from "@/data/breakpoints.json";
import augmentShift from "@/data/augment-item-shift.json";
import augmentItemPoints from "@/data/augment-item-points.json";

// Champion x augment x item interactions (interaction sweep 2026-11-28, thread "Find champion, augment and item
// interaction bugs"). Every champion takes each of its top pool augments plus every augment that lifts an item limit
// or sets an item quest, with no items and with its first core item, and must keep these promises whatever the day's
// data says:
//  - never two items of a limit group an augment lifts unless that augment is taken (Upgrade Immolate gave Leona
//    Sunfire with Hollow Radiance; Upgrade Ravenous Hydra gave Garen Ravenous with Stridebreaker)
//  - a quest augment's items come as a set (Galio's Wooglet's path had Zhonya's and no Rabadon's)
//  - buying what Next says never makes the next plan drop it, tell you to sell it, or flip the build switch (Cho'Gath
//    was told to rush Lich Bane for Ethereal Weapon and then to sell it; Ashe's Wooglet's AP switch undid itself)

// Each feed builds synchronously for seconds (overlay and augment picks about 10 s each locally, 1.7x that on CI). Loaded
// back to back they ran as one block past vitest's 60 s RPC limit ("Timeout calling onTaskUpdate") with every test
// green, so hand the worker its event loop back before and after each one.
const tick = () => new Promise((r) => setImmediate(r));
const once = (get: () => Response) => { let p: Promise<unknown> | null = null; return () => (p ??= (async () => { await tick(); const j = await get().json(); await tick(); return j; })()); };
const overlayJSON = once(overlayGET), kindsJSON = once(kindsGET), picksJSON = once(picksGET), fitJSON = once(fitGET);
const LIFTERS = Object.values(LIFTED_BY).flatMap((g) => g.by);

type Step = { champ: OverlayChamp; game: GameState; taken: number[]; out: Plan };
let cache: Promise<{ steps: Step[]; k: Kinds; picks: Picks; fit: Fit }> | null = null;
function sweep() {
  return (cache ??= (async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const legend = (id: number) => (k.recipes[String(ownedId(id))]?.[1] ?? 0) >= 2000 && !k.boots.includes(ownedId(id));
    const steps: Step[] = [];
    const inPool = new Set(Object.values(picks.champions).flatMap((l) => l.map((x) => x[0])));
    const outOfPool = [...new Set([...AUGMENT_ITEMS.map((x) => x.augment), ...Object.keys(CONVERTERS).map(Number), ...Object.keys(TYPE_SWITCH).map(Number), ...Object.keys(augmentShift.pairs).map(Number)])]
      .filter((a) => a >= 1000 && !inPool.has(a));
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      const ck = Object.keys(picks.champions).find((x) => x.toLowerCase() === c.id.toLowerCase());
      const pool = (ck ? picks.champions[ck] : []).map((x) => x[0]);
      const special = new Set([...LIFTERS, ...Object.keys(QUEST_ITEMS).map(Number), 1319, 2140, 1029, 1044, 3081]);
      // plus every augment the engine has data for that no current pool offers (Critical Missile and others from
      // older patches: Riot brings augments back, Nico 2026-11-28), so their rules stay tested
      const augs = [...new Set([...pool.slice(0, 10), ...pool.filter((a) => special.has(a)), ...outOfPool])];
      const core = (c.items ?? []).map((x) => itemId(x.icon)).filter((i) => i > 0 && legend(i));
      for (const a of augs) for (const items of [[], core.slice(0, 1)]) {
        const game: GameState = { champ: c.id, items, level: 6 + items.length * 3, t: 300 + items.length * 300, gold: 0 };
        steps.push({ champ: c, game, taken: [a], out: plan({ champ: c, kinds: k, picks, fit, game, taken: [a] }) });
      }
    }
    return { steps, k, picks, fit };
  })());
}

describe("item limits an augment lifts", () => {
  it("Immolate and Hydra groups hold unless Icathia's Fall or Ultra Hydra is taken", () => {
    expect(clashes(3068, 6664)).toBe(true); // Sunfire Aegis + Hollow Radiance
    expect(clashes(3074, 3748)).toBe(true); // Ravenous + Titanic
    expect(clashes(3074, 6631)).toBe(true); // Ravenous + Stridebreaker
    expect(clashes(3068, 6664, limitIndex(undefined, [1361]))).toBe(false);
    expect(clashes(3074, 6698, limitIndex(undefined, [2141]))).toBe(false);
    expect(clashes(3074, 6698, limitIndex(undefined, [1361]))).toBe(true);
    // wiki: Ultra Hydra lifts the limit for Tiamat and the three Hydras only; Icathia's Fall for Sunfire and Hollow only
    expect(clashes(3074, 6631, limitIndex(undefined, [2141]))).toBe(true); // Stridebreaker stays limited
    expect(clashes(3077, 3748, limitIndex(undefined, [2141]))).toBe(false); // Tiamat with Titanic
    expect(clashes(6660, 3068, limitIndex(undefined, [1361]))).toBe(true); // Bami's Cinder stays limited
  });
  it("the engine reads the same rule from damage-types.json", async () => {
    const k = (await kindsJSON()) as Kinds;
    expect(itemRules(k).clash(3068, 6664)).toBe(true);
    expect(itemRules(k, [1361]).clash(3068, 6664)).toBe(false);
    expect(itemRules(k, [2141]).clash(3748, 6698)).toBe(false);
    expect(itemRules(k, [2141]).clash(3068, 6664)).toBe(true);
    expect(itemRules(k, [2141]).clash(6631, 3074)).toBe(true);
    expect(itemRules(k, [2141]).clash(6698, 3074)).toBe(false);
    expect(itemRules(k, [1361]).clash(6660, 6664)).toBe(true);
  });
});

describe("engine interaction sweep (every champion, its pool augments)", () => {
  it("never puts two items of a lifted group in a path without the augment that lifts it", async () => {
    const { steps, k } = await sweep();
    expect(steps.length).toBeGreaterThan(1000);
    const groups = (k.liftedLimits ?? []).map((g) => ({ items: new Set(g.items), by: g.by, lift: new Set(g.lift ?? g.items) }));
    expect(groups.length).toBeGreaterThan(0);
    for (const s of steps) {
      await new Promise((r) => setImmediate(r));
      const path = s.out.path.map((x) => ownedId(itemId(x.icon)));
      for (const g of groups) {
        const inG = path.filter((i) => g.items.has(i));
        const lifted = g.by.some((a) => s.taken.includes(a)) ? inG.filter((i) => g.lift.has(i)) : [];
        // at most one item of the group, or only items the taken augment lifts
        if (inG.length > 1) expect(lifted.length, `${s.champ.id} taken ${s.taken} items ${s.game.items} path ${path}`).toBe(inG.length);
      }
    }
  }, 300_000);

  it("a quest augment's items come as a set", async () => {
    const { steps } = await sweep();
    let seen = 0;
    for (const s of steps) for (const a of s.taken) {
      const req = QUEST_ITEMS[a];
      if (!req) continue;
      const path = s.out.path.map((x) => ownedId(itemId(x.icon)));
      if (!req.some((i) => path.includes(i))) continue;
      seen++;
      expect(req.filter((i) => !path.includes(i)), `${s.champ.id} taken ${s.taken} items ${s.game.items} path ${path}`).toEqual([]);
    }
    expect(seen).toBeGreaterThan(50);
  }, 300_000);

  it("buying what Next says keeps it: no drop, no sell tip, no switch flip", async () => {
    const { steps, k, picks, fit } = await sweep();
    const legend = (id: number) => (k.recipes[String(ownedId(id))]?.[1] ?? 0) >= 2000 && !k.boots.includes(ownedId(id));
    for (const s of steps) {
      await new Promise((r) => setImmediate(r));
      const nx = s.out.next[0] ? itemId(s.out.next[0].icon) : 0;
      if (!nx || !legend(nx)) continue;
      const game = { ...s.game, items: [...s.game.items, nx] };
      const o2 = plan({ champ: s.champ, kinds: k, picks, fit, game, taken: s.taken });
      const p2 = o2.path.map((x) => ownedId(itemId(x.icon)));
      const at = `${s.champ.id} taken ${s.taken} items ${s.game.items} bought ${nx}: path ${s.out.path.map((x) => itemId(x.icon))} -> ${p2}`;
      expect(p2, at).toContain(ownedId(nx));
      expect(o2.tips.filter((t) => t.kind === "sell" && ownedId(t.item!) === ownedId(nx)), at).toEqual([]);
      expect(o2.switched?.style ?? null, at).toBe(s.out.switched?.style ?? null);
    }
  }, 300_000);

  // 2026-12-26 data: Upgrade Ravenous Hydra rushed Ravenous Hydra into Shyvana's path (its build list then held Overlord's
  // Bloodmail, Riftmaker, Shadowflame and Death's Dance, a tie) and buying it switched her to AD; Upgrade augments did
  // the same on Dr. Mundo and Poppy (Enchanter). A rush never makes buying Next switch the build, for every champion.
  it("buying an item an Upgrade augment rushed never switches the build (augmentRush)", async () => {
    const { k, picks, fit } = await sweep();
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const legend = (id: number) => (k.recipes[String(ownedId(id))]?.[1] ?? 0) >= 2000 && !k.boots.includes(ownedId(id));
    let rushed = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      const core = (c.items ?? []).map((x) => itemId(x.icon)).filter((i) => i > 0 && legend(i));
      for (const a of Object.keys(UPGRADES).map(Number)) for (const items of [[], core.slice(0, 1)]) {
        const game: GameState = { champ: c.id, items, level: 6 + items.length * 3, t: 300 + items.length * 300, gold: 0 };
        const o1 = plan({ champ: c, kinds: k, picks, fit, game, taken: [a] });
        const nx = o1.next[0] ? itemId(o1.next[0].icon) : 0;
        // (Next the item the augment upgrades, the one it rushed)
        if (!nx || !legend(nx) || !o1.rules.includes("augmentRush") || !UPGRADES[a].includes(ownedId(nx))) continue;
        rushed++;
        const o2 = plan({ champ: c, kinds: k, picks, fit, game: { ...game, items: [...items, nx] }, taken: [a] });
        expect(o2.switched?.style ?? null, `${c.id} taken ${a} items ${items} bought ${nx}`).toBe(o1.switched?.style ?? null);
      }
    }
    expect(rushed).toBeGreaterThan(0);
  }, 300_000);

  // 2026-12-26: Olaf's fighter path holds Infinity Edge (a card swap); with Upgrade Collector, which triggers his crit niche
  // build, buying that Infinity Edge counted as the second sign of crit and switched him to it. An item the path itself
  // lists is never that sign: with any augment that triggers one of the champion's niche builds, buying Next keeps the build.
  it("buying Next while holding a niche build's trigger never switches the build (nicheIntent)", async () => {
    const { k, picks, fit } = await sweep();
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const legend = (id: number) => (k.recipes[String(ownedId(id))]?.[1] ?? 0) >= 2000 && !k.boots.includes(ownedId(id));
    let bought = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      const styles = picks.builds?.[Object.keys(picks.builds ?? {}).find((x) => x.toLowerCase() === c.id.toLowerCase()) ?? ""] ?? [];
      const triggers = [...new Set(styles.flatMap((st) => st[5] ?? []))];
      const core = (c.items ?? []).map((x) => itemId(x.icon)).filter((i) => i > 0 && legend(i));
      for (const a of triggers) for (const items of [[], core.slice(0, 1)]) {
        const game: GameState = { champ: c.id, items, level: 6 + items.length * 3, t: 300 + items.length * 300, gold: 0 };
        const o1 = plan({ champ: c, kinds: k, picks, fit, game, taken: [a] });
        const nx = o1.next[0] ? itemId(o1.next[0].icon) : 0;
        if (!nx || !legend(nx)) continue;
        bought++;
        const o2 = plan({ champ: c, kinds: k, picks, fit, game: { ...game, items: [...items, nx] }, taken: [a] });
        expect(o2.switched?.style ?? null, `${c.id} taken ${a} items ${items} bought ${nx}`).toBe(o1.switched?.style ?? null);
      }
    }
    expect(bought).toBeGreaterThan(50);
  }, 300_000);
});

describe("an item you hold most of the parts for (heldOffPath)", () => {
  // Item check of the 2026-12-26 games: Sivir held B. F. Sword and Pickaxe (2,175 of Infinity Edge's 3,500 gold) and her
  // path went on to Blade of the Ruined King; Rammus held 2,100 gold of Jak'Sho's parts and it was never in his path.
  it("goes into the path and is Next, on every champion, for every item of its own list", async () => {
    const { k, picks, fit } = await sweep();
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const price = (i: number) => k.recipes[String(i)]?.[1] ?? 0;
    const kids = (i: number) => (k.recipes[String(i)]?.[2] ?? []).map(ownedId);
    // the gold of an item's price these parts cover, parts of its parts included (Slingshot's Daggers)
    const uses = (o: number, held: number[]): number => {
      const got = kids(o).map((x) => { const j = held.indexOf(x); if (j >= 0) held.splice(j, 1); return j >= 0; });
      return kids(o).reduce((n, x, j) => n + (got[j] ? price(x) : uses(x, held)), 0);
    };
    let off = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      const run = (items: number[]) => plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items, level: 9, t: 500, gold: 0 }, taken: [] });
      const path = run([]).path.map((x) => ownedId(itemId(x.icon)));
      const rare = new Set((c.rareItems ?? []).map(ownedId));
      const listed = [...new Set(Object.keys(c.itemScores ?? {}).map((x) => ownedId(Number(x))))].filter((i) => price(i) >= 2000 && !k.boots.includes(i) && !rare.has(i));
      const most = (c.bought ?? []).map(([i]) => ownedId(i)).filter((i) => listed.includes(i) && !path.includes(i)).slice(0, 4);
      for (const i of most) {
        const parts = kids(i).filter((x) => !k.boots.includes(x) && x !== 3070);
        const gold = (x: number[]) => x.reduce((n, y) => n + price(y), 0);
        // these parts say this item, and no other of the champion's list or path uses as much of them
        if (gold(parts) < HELD_OVER_BOOTS || [...listed, ...path].some((o) => o !== i && uses(o, [...parts]) >= HELD_OVER_BOOTS)) continue;
        off++;
        const p = run(parts);
        const at = `${c.id} holds ${parts} of ${i}: ${p.path.map((x) => itemId(x.icon))}`;
        expect(p.path.map((x) => ownedId(itemId(x.icon))), at).toContain(i);
        expect(p.next[0] ? ownedId(itemId(p.next[0].icon)) : 0, at).toBe(i);
        expect(p.path.length, at).toBeLessThanOrEqual(6);
      }
    }
    expect(off).toBeGreaterThan(200);
  }, 300_000);

  // Queue check of 2026-12-27: with a Tear and a Giant's Belt the Tear alone made Winter's Approach "the most held", over
  // a planned Heartsteel that uses the same Belt. Parts that build both items don't push the plan aside.
  it("only when it uses over 400 gold more of the parts than any planned item", async () => {
    const { k, picks, fit } = await sweep();
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const price = (i: number) => k.recipes[String(i)]?.[1] ?? 0;
    const kids = (i: number) => (k.recipes[String(i)]?.[2] ?? []).map(ownedId);
    const uses = (o: number, held: number[]): number => {
      const got = kids(o).map((x) => { const j = held.indexOf(x); if (j >= 0) held.splice(j, 1); return j >= 0; });
      return kids(o).reduce((n, x, j) => n + (got[j] ? price(x) : uses(x, held)), 0);
    };
    let ran = 0, close = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      const run = (items: number[]) => plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items, level: 9, t: 500, gold: 0 }, taken: [] });
      const ids = (p: ReturnType<typeof plan>) => p.path.map((x) => ownedId(itemId(x.icon)));
      const before = ids(run([]));
      const listed = [...new Set((c.bought ?? []).map(([i]) => ownedId(i)))].filter((i) => price(i) >= 2000 && !k.boots.includes(i) && !before.includes(i)).slice(0, 12);
      for (const i of listed) {
        const parts = kids(i).filter((x) => !k.boots.includes(x));
        const mine = uses(i, [...parts]);
        if (mine < HELD_OVER_BOOTS) continue;
        const p = run(parts);
        const rival = Math.max(0, ...before.filter((o) => !k.boots.includes(o)).map((o) => uses(o, [...parts])));
        if (mine - rival <= HELD_LEAD) close++;
        if (!p.rules?.includes("heldOffPath")) continue;
        ran++;
        const at = `${c.id} holds ${parts}: ${ids(p)}`;
        const by = ids(p).filter((x) => !k.boots.includes(x)).map((x) => uses(x, [...parts])).sort((a, b) => b - a);
        expect(by[0] - (by[1] ?? 0), at).toBeGreaterThan(HELD_LEAD);
      }
    }
    expect(ran).toBeGreaterThan(200);
    expect(close).toBeGreaterThan(20);
  }, 300_000);
});

describe("Mercury's Treads vs a magic-heavy team (mercuryVsMagic)", () => {
  // Real replay 2026-11-28: "Vs magic damage" lit in 6,415 moments, and Mercury's Treads (a proven counter) was never
  // offered because no champion files it as situational. Every champion whose path has boots now gets it, in place of
  // the boots, unless it already owns other boots.
  it("every champion with boots in its path gets Mercury's vs five mages, and never once other boots are owned", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const mages = Object.entries(k.champions).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c]) => c);
    const enemies = mages.map((c) => ({ champ: c, items: [], level: 10 }));
    const boots = new Set(k.boots);
    let seen = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      const own = (c.items ?? []).map((x) => itemId(x.icon));
      const pathBoots = own.find((i) => boots.has(i));
      if (!pathBoots || pathBoots === 3111) continue;
      const game: GameState = { champ: c.id, items: [], level: 8, t: 480, gold: 0, enemies };
      const out = plan({ champ: c, kinds: k, picks, fit, game, taken: [] });
      const merc = out.path.some((x) => itemId(x.icon) === 3111) || out.swaps.some((s) => itemId(s.item.icon) === 3111);
      // two other swaps can fill the swap slots first; where Mercury's costs the champion damage even vs five mages it
      // is an option under the path instead (bootsTradeoff, Nico 2026-12-04)
      const costly = (bootsCost(c.id, 3111) ?? 0) <= -1;
      if (costly) {
        expect(out.swaps.some((s) => itemId(s.item.icon) === 3111), c.id).toBe(false);
        expect(out.rules, c.id).toContain("bootsTradeoff");
      } else if (out.swaps.length < 2) expect(merc, `${c.id} path ${out.path.map((x) => itemId(x.icon))} swaps ${out.swaps.map((s) => itemId(s.item.icon))}`).toBe(true);
      if (merc) seen++;
      expect(out.path.filter((x) => boots.has(itemId(x.icon))).length, c.id).toBeLessThanOrEqual(1);
      // owning the build's boots: no Mercury's on top
      const o2 = plan({ champ: c, kinds: k, picks, fit, game: { ...game, items: [pathBoots] }, taken: [] });
      expect(o2.swaps.some((s) => itemId(s.item.icon) === 3111) || o2.path.some((x) => itemId(x.icon) === 3111), `${c.id} owns ${pathBoots}`).toBe(false);
    }
    expect(seen).toBeGreaterThan(70);
  }, 300_000);
});

describe("boots swapped for boots keep the boots' turn", () => {
  // Real replay 2026-11-28 (Engine 1.4.35): a player who bought three legendaries past the build's boots (ownedReplan
  // moves skipped boots behind) was told Mercury's Treads Next over the legendary they were buying, in ~600 moments.
  it("Mercury's Treads vs five mages never comes before the legendary Next was", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const mages = Object.entries(k.champions).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c]) => c);
    const boots = new Set(k.boots);
    const legend = (id: number) => (k.recipes[String(ownedId(id))]?.[1] ?? 0) >= 2000 && !boots.has(ownedId(id));
    let seen = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      const core = (c.items ?? []).map((x) => itemId(x.icon));
      if (!core.some((i) => boots.has(i)) || core.includes(3111)) continue;
      const legs = core.filter(legend).slice(0, 3);
      if (legs.length < 3) continue;
      const game: GameState = { champ: c.id, items: legs, level: 14, t: 840, gold: 0, enemies: [] };
      const calm = plan({ champ: c, kinds: k, picks, fit, game, taken: [] });
      if (!calm.next[0] || boots.has(itemId(calm.next[0].icon))) continue;
      const out = plan({ champ: c, kinds: k, picks, fit, game: { ...game, enemies: mages.map((m) => ({ champ: m, items: [], level: 14 })) }, taken: [] });
      if (!out.path.some((x) => itemId(x.icon) === 3111)) continue;
      seen++;
      expect(itemId(out.next[0].icon), `${c.id} items ${legs}: Next ${itemId(calm.next[0].icon)} without mages`).not.toBe(3111);
    }
    expect(seen).toBeGreaterThan(20);
  }, 300_000);
});

describe("Mercury's Treads and augment boots", () => {
  it("Don't Blink's Boots of Swiftness stays; Mercury's doesn't replace it", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const mages = Object.entries(k.champions).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c]) => ({ champ: c, items: [], level: 10 }));
    let seen = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      const out = plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items: [], level: 8, t: 480, gold: 0, enemies: mages }, taken: [1026] });
      const ids = [...out.path.map((x) => itemId(x.icon)), ...out.swaps.map((s) => itemId(s.item.icon))];
      if (!ids.includes(3009)) continue;
      seen++;
      expect(out.path.map((x) => itemId(x.icon)), c.id).not.toContain(3111);
      expect(out.swaps.map((s) => itemId(s.item.icon)), c.id).not.toContain(3111);
    }
    expect(seen).toBeGreaterThan(0);
  }, 300_000);
});

describe("sell tips (sellMismatch) on real-game shapes", () => {
  // Real replay 2026-11-28 (all 10 players of 1,250 archived games): "Sell Bandlepipes for Boots of Swiftness" with a
  // slot free, and AP Galio told to sell Rylai's because his tank and fighter cores read AD. A sell tip never names
  // an item of a type the champion's players build, never sells for boots, and the path never keeps what it sells.
  it("never sells a type the champion's players build, never for boots, never an item the path keeps", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const pure = (i: number) => { const t = k.items[String(i)] ?? []; return t.includes("ad") && !t.includes("ap") ? "ad" : t.includes("ap") && !t.includes("ad") ? "ap" : ""; };
    let tips = 0;
    for (const c of champs) for (const off of [3116, 3089, 3031, 6676, 2524]) for (const gold of [0, 3000]) {
      await new Promise((r) => setImmediate(r));
      const game: GameState = { champ: c.id, items: [off], level: 9, t: 540, gold, enemies: [] };
      const out = plan({ champ: c, kinds: k, picks, fit, game, taken: [] });
      const path = out.path.map((x) => ownedId(itemId(x.icon)));
      for (const t of out.tips.filter((x) => x.kind === "sell")) {
        tips++;
        const at = `${c.id} owns ${off} gold ${gold}: ${t.text} path ${path}`;
        expect(path, at).not.toContain(ownedId(t.item!));
        expect(k.boots.includes(out.next[0] ? itemId(out.next[0].icon) : 0), at).toBe(false);
        const p = pure(ownedId(t.item!));
        if (p && c.typeShare) expect(c.typeShare[p as "ap" | "ad"], at).toBeLessThan(TYPE_MIN);
      }
    }
    expect(tips).toBeGreaterThan(0);
  }, 300_000);
});

describe("armor vs marksmen (armorVsMarksmen)", () => {
  // Real replay 2026-11-28: "Vs auto attacks" lit in 1,793 moments; in 610 the champion's own build lists had an armor
  // legendary that was never offered because none was filed as situational (Karthus, Aurora, Tryndamere, Master Yi).
  it("a champion whose build lists hold an armor legendary gets one vs three marksmen", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const marks = Object.entries(fit.champions ?? {}).filter(([, v]) => v[1].includes("Marksman")).slice(0, 3).map(([c]) => c);
    expect(marks.length).toBe(3);
    const enemies = [...marks, "Garen", "Darius"].map((c) => ({ champ: c, items: [], level: 10 }));
    const armor = (i: number) => (k.items[String(i)] ?? []).includes("armor") && (k.recipes[i]?.[1] ?? 0) >= 2000 && !k.boots.includes(i);
    let seen = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      if (marks.includes(c.id)) continue;
      const lists = [...(c.rest ?? []), ...(c.full ?? []), ...(c.later ?? []), ...(c.situational ?? [])].map((x) => itemId(x.icon));
      if (!lists.some(armor)) continue;
      const out = plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items: [], level: 8, t: 480, gold: 0, enemies }, taken: [] });
      const ids = [...out.path.map((x) => itemId(x.icon)), ...out.swaps.map((s) => itemId(s.item.icon))];
      // unless the champion's own real games clearly favour what the armor item would replace (dataVeto, 2026-12-10)
      if (out.swaps.length < 2 && !out.rules.includes("dataVeto")) expect(ids.some(armor), `${c.id} path ${out.path.map((x) => itemId(x.icon))} swaps ${out.swaps.map((s) => itemId(s.item.icon))}`).toBe(true);
      seen++;
    }
    expect(seen).toBeGreaterThan(50);
  }, 300_000);
});

describe("Draw Your Sword makes you melee (meleeOnly)", () => {
  // Wiki item data: Runaan's Hurricane "Can only be purchased on ranged champions"; Draw Your Sword: "Become melee".
  // Archive: 0 of 189 holders bought Runaan's after taking it.
  it("no unbought Runaan's Hurricane once Draw Your Sword is taken; an owned one stays", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    let seen = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      const lists = [...(c.items ?? []), ...(c.rest ?? []), ...(c.full ?? []), ...(c.later ?? []), ...(c.situational ?? [])].map((x) => ownedId(itemId(x.icon)));
      if (!lists.includes(3085)) continue;
      seen++;
      const game: GameState = { champ: c.id, items: [], level: 8, t: 480, gold: 0, enemies: [] };
      const out = plan({ champ: c, kinds: k, picks, fit, game, taken: [1134] });
      const ids = [...out.path, ...out.swaps.map((s) => s.item), ...out.pointers.map((p) => p.item), ...out.next].map((x) => ownedId(itemId(x.icon)));
      expect(ids, `${c.id} path ${out.path.map((x) => itemId(x.icon))}`).not.toContain(3085);
      expect(out.path.length, c.id).toBeGreaterThanOrEqual(5);
      const own = plan({ champ: c, kinds: k, picks, fit, game: { ...game, items: [3085] }, taken: [1134] });
      expect(own.path.map((x) => ownedId(itemId(x.icon))), c.id).toContain(3085);
    }
    expect(seen).toBeGreaterThan(5);
  }, 300_000);
});

describe("a finished quest", () => {
  // Wiki: on completing the quest the items "convert ... into" Wooglet's Witchcap / Void Immolation / Ultra Hydra (Data
  // Dragon 16.23: 228002, 223069, 226668); timelines show the quest items destroyed at that moment. The engine must
  // not ask for them again.
  it("never asks to rebuy the items a quest converted", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const reward: Record<number, number> = { 1156: 228002, 1361: 223069, 2141: 226668 };
    let seen = 0;
    for (const c of champs) for (const [aug, req] of Object.entries(QUEST_ITEMS)) {
      if (!reward[Number(aug)]) continue; // Steel Your Heart converts nothing: Heartsteel stays
      const game: GameState = { champ: c.id, items: [reward[Number(aug)]], level: 14, t: 900, gold: 3000, enemies: [] };
      const out = plan({ champ: c, kinds: k, picks, fit, game, taken: [Number(aug)] });
      const open = [...out.next, ...out.swaps.map((s) => s.item)].map((x) => ownedId(itemId(x.icon)));
      expect(open.filter((i) => req.includes(i)), `${c.id} ${aug}: path ${out.path.map((x) => itemId(x.icon))}`).toEqual([]);
      expect(out.path.map((x) => ownedId(itemId(x.icon))), c.id).toContain(ownedId(reward[Number(aug)]));
      seen++;
    }
    expect(seen).toBeGreaterThan(300);
  }, 300_000);
});

describe("kitFit pairs need the augment to move the rate", () => {
  // Real replay 2026-11-28: Yuumi with Critical Missile got Infinity Edge as a swap. Critical Missile -> Infinity Edge
  // is 81% of holders, but 64% without it: the holders are crit champions. A pair fits any champion only with a 20+ pt
  // lift (the sanity test's bar); otherwise the item must fit the kit like any other.
  it("an AP enchanter gets no Infinity Edge from Critical Missile", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    let seen = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      if ((c.typeShare?.ad ?? 1) >= TYPE_MIN) continue;
      // unless the champion's own players clearly win with it (clearlyBetter lists it, any class: Akali's Infinity
      // Edge, 2% of her players at +2 pts, Nico 2026-12-04 "don't limit champs to their own class's items")
      if ((c.later ?? []).some((l) => itemId(l.icon) === 3031)) continue;
      seen++;
      const out = plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items: [], level: 13, t: 600, gold: 0, enemies: [] }, taken: [1356] });
      const ids = [...out.path, ...out.swaps.map((s) => s.item), ...out.pointers.map((p) => p.item)].map((x) => ownedId(itemId(x.icon)));
      expect(ids, c.id).not.toContain(3031);
    }
    expect(seen).toBeGreaterThan(10);
  }, 300_000);
});

describe("owning a part keeps the item", () => {
  // Real replay 2026-11-28: Malphite with Armored Impact lost Thornmail once he held Bramble Vest (they share a limit
  // group, but you build one into the other).
  it("holding a component of the next item never drops that item", async () => {
    const { steps, k, picks, fit } = await sweep();
    let seen = 0;
    for (const s of steps.filter((_, i) => i % 3 === 0)) {
      await new Promise((r) => setImmediate(r));
      const nx = s.out.next[0] ? ownedId(itemId(s.out.next[0].icon)) : 0;
      const part = (k.recipes[String(nx)]?.[2] ?? []).map(ownedId).find((p) => (k.recipes[String(p)]?.[1] ?? 0) > 0 && !k.boots.includes(p));
      if (!nx || !part || k.boots.includes(nx)) continue;
      seen++;
      const o2 = plan({ champ: s.champ, kinds: k, picks, fit, game: { ...s.game, items: [...s.game.items, part] }, taken: s.taken });
      expect(o2.path.map((x) => ownedId(itemId(x.icon))), `${s.champ.id} taken ${s.taken} holds ${part} of ${nx}`).toContain(nx);
    }
    expect(seen).toBeGreaterThan(500);
  }, 300_000);
});

describe("crit items need the crit style (kitFit)", () => {
  // Out-of-pool sweep 2026-11-28 (Critical Missile, removed but Riot brings augments back): Ivern and Renata got
  // Infinity Edge rushed. A crit item an augment adds needs the crit style among the champion's own buys (styleShare
  // >= TYPE_MIN) or a crit augment, unless the champion's own builds list it.
  it("no added crit item for a champion whose players never build crit", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const crit = (i: number) => (k.items[String(i)] ?? []).includes("crit");
    let seen = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      // critShare (all legendary buys) where the overlay has it: tanks' styleShare is a handful of styled picks
      if ((c.critShare ?? c.styleShare?.crit ?? 1) >= TYPE_MIN) continue;
      const own = [...(c.items ?? []), ...(c.rest ?? []), ...(c.full ?? []), ...(c.later ?? []), ...(c.situational ?? []), ...(c.laterSlots ?? []).flatMap((x) => x.items), ...(c.builds ?? []).flatMap((b) => [...(b.items ?? []), ...(b.rest ?? []), ...(b.full ?? [])])].map((x) => ownedId(itemId(x.icon)));
      if (own.some(crit)) continue;
      seen++;
      const out = plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items: [], level: 3, t: 180, gold: 1500, enemies: [] }, taken: [1356] });
      expect(out.path.map((x) => ownedId(itemId(x.icon))).filter(crit), c.id).toEqual([]);
    }
    expect(seen).toBeGreaterThan(10);
  }, 300_000);
});

describe("an augment's swap keeps what another augment needs (questItems)", () => {
  // Real replay 2026-11-28: Shen with Armored Impact and Tank Engine lost Thornmail to an estimated Jak'Sho swap that took
  // the last open slot. Since 2026-12-25 a pair item most holders build gives way only to one that's worth more to the
  // champion with the augments held (itemWorth), or keeps its place where the champion's own holders adopt it
  // (holderItems); an item the augment's own text requires (Steel Your Heart's Heartsteel) never gives way.
  it("an augment swap never replaces an item another augment requires, nor its confirmed pair for a worse one", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const pairs = AUGMENT_ITEMS.filter((x) => x.rate >= 0.5 && x.rate - x.base >= 0.2);
    let seen = 0;
    const worse: string[] = [];
    for (const c of champs) {
      const ck = Object.keys(picks.champions).find((x) => x.toLowerCase() === c.id.toLowerCase());
      const pool = (ck ? picks.champions[ck] : []).map((x) => x[0]);
      // hand the worker back its event loop between champions: a long synchronous sweep times out vitest's RPC
      // ("Timeout calling onTaskUpdate") on the slower CI runners
      await new Promise((r) => setImmediate(r));
      for (const p of pairs) {
        if (!pool.includes(p.augment)) continue;
        for (const other of pool.filter((a) => a !== p.augment)) {
          for (const items of [(c.items ?? []).map((x) => itemId(x.icon)).filter((i) => i > 0 && !k.boots.includes(ownedId(i))).slice(0, 2)]) {
            // the pair augment taken second: the first one's rush moves the pair item back to the last open slot
            const taken = [other, p.augment];
            const out = plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items, level: 10, t: 600, gold: 0 }, taken });
            for (const s of out.swaps) if (s.kind === "augment" && s.replaces) {
              seen++;
              const out0 = ownedId(itemId(s.replaces.icon)), at = `${c.id} taken ${taken} items ${items}: ${itemId(s.item.icon)} replaced the ${p.augment} pair item`;
              expect(QUEST_ITEMS[p.augment] ?? [], at).not.toContain(out0);
              if (out0 !== ownedId(p.item)) continue;
              const [mine, theirs] = [itemId(s.item.icon), p.item].map((i) => itemWorth(c.id, taken, i));
              if (mine !== null && theirs !== null && mine < theirs) worse.push(at);
            }
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(50);
    // the last open slot decides, not the worth (tested 2026-12-25: choosing by worth here did worse), so it's rare, not never
    expect(worse.length / seen, worse.slice(0, 5).join("\n")).toBeLessThan(0.002);
  }, 300_000);
});

describe("what an item is worth with the augments held (itemWorth, code review 2026-12-25)", () => {
  it("counts the champion's own augment points before the pooled ones, as augmentCloseCall does", () => {
    type Rows = Record<string, Record<string, [number, number]>>;
    const { augments, champions } = augmentItemPoints as unknown as { augments: Rows; champions: Record<string, Rows> };
    let own = 0, pooled = 0;
    const wrong: string[] = []; // one assertion at the end: one per row took over 5 s on CI
    for (const [champ, rows] of Object.entries(champions)) for (const [aug, items] of Object.entries(rows)) for (const id of new Set([...Object.keys(items), ...Object.keys(augments[aug] ?? {})])) {
      const bare = itemWorth(champ, [], Number(id));
      if (bare === null) continue;
      if (items[id]) own++; else pooled++;
      if (Math.abs(itemWorth(champ, [Number(aug)], Number(id))! - bare - (items[id] ?? augments[aug][id])[0]) > 1e-6) wrong.push(`${champ} ${aug} ${id}`);
    }
    expect(wrong).toEqual([]);
    expect(own).toBeGreaterThan(500);
    expect(pooled).toBeGreaterThan(500);
  });

  it("an augment's item waits for the core only when it's worth less than every core item left (augmentItemsEarly)", async () => {
    // Annie with Mind to Matter: Archangel's Staff went into the core first and pushed Shadowflame, the weakest core
    // item, past the first places, so Rod of Ages was held to a stronger item than the core's weakest
    const { steps, k } = await sweep();
    const late: string[] = [];
    let seen = 0;
    for (const { champ, game, taken, out } of steps) {
      if (!out.rules.includes("augmentItemsEarly")) continue;
      const swaps = out.swaps.filter((s) => s.kind === "augment" && s.replaces);
      if (swaps.length < 2) continue;
      // a converter's own item add reports the same rule for its timing, with no swap held back
      if (taken.some((a) => CONVERTERS[String(a)])) continue;
      const worth = (i: number) => itemWorth(champ.id, taken, i);
      const core = new Set((champ.items ?? []).map((x) => ownedId(itemId(x.icon))));
      const left = out.path.map((p) => ownedId(itemId(p.icon))).filter((i) => core.has(i) && !game.items!.includes(i) && !k.boots.includes(i));
      const low = Math.min(...left.map((i) => worth(i) ?? Infinity));
      seen++;
      if (swaps.every((s) => (worth(itemId(s.item.icon)) ?? -Infinity) >= low)) late.push(`${champ.id} ${taken} ${game.items}`);
    }
    expect(seen).toBeGreaterThan(5);
    expect(late).toEqual([]);
  }, 300_000);
});

describe("a quest's items are never sold while the path finishes it (sellMismatch, code review 2026-12-25)", () => {
  it("holds on every champion one item short of the quest, whatever the items' damage type", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const quests = Object.entries(QUEST_ITEMS).map(([a, req]) => [Number(a), req] as const).filter(([, req]) => req.length > 1);
    const sold: string[] = [];
    let seen = 0;
    for (const c of champs) {
      await new Promise((r) => setImmediate(r));
      for (const [a, req] of quests) for (const missing of req) {
        const out = plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items: [...req.filter((i) => i !== missing), 3047], level: 14, t: 900, gold: 3500 }, taken: [a] });
        if (!out.path.some((p) => ownedId(itemId(p.icon)) === missing)) continue;
        seen++;
        for (const t of out.tips) if (t.kind === "sell" && req.includes(Number(t.item))) sold.push(`${c.id} ${a}: ${t.text}`);
      }
    }
    expect(seen).toBeGreaterThan(100);
    expect(sold).toEqual([]);
  }, 300_000);
});

describe("how tanky the enemies read (enemyStats)", () => {
  // Nico's Briar game 2026-12-27: the same enemy team crossed the health bar four times in seven minutes, and
  // the last item with it, because a typical team was counted without its starting items, parts and boots.
  const team = (...e: [string, number, number[]][]) => e.map(([champ, level, items]) => ({ champ, level, items }));
  const SEEN = [
    team(["Leona", 3, [6660, 1028, 1029]], ["Warwick", 3, [1011, 1028]], ["Draven", 3, [3134, 1001, 2003]], ["Malzahar", 1, []], ["Varus", 1, []]),
    team(["Leona", 5, [6660, 1028, 1031]], ["Warwick", 5, [1011, 1028, 1028]], ["Draven", 5, [3134, 1001]], ["Malzahar", 5, [3802, 1052]], ["Varus", 5, [1053, 1043]]),
    team(["Leona", 6, [3068, 3111]], ["Warwick", 6, [3084]], ["Draven", 6, [3134, 1001, 1037, 1018]], ["Malzahar", 6, [3802, 2508]], ["Varus", 6, [3153]]),
    team(["Leona", 7, [3068, 3111, 1011, 1028]], ["Warwick", 7, [3084, 1043, 1036]], ["Draven", 7, [6676, 3006]], ["Malzahar", 7, [2503, 1052]], ["Varus", 8, [3153]]),
    team(["Leona", 9, [3068, 3111, 1011, 1011]], ["Warwick", 9, [3084, 3153]], ["Draven", 10, [6676, 3006, 1038, 1018]], ["Malzahar", 9, [2503, 6653]], ["Varus", 9, [3153, 3087]]),
  ];

  it("keeps every champion's build the same against a team that only got older", async () => {
    const { k, picks, fit } = await sweep();
    const lit = SEEN.map((e) => !!triggers(k, null, e)["Vs high health"]);
    expect(new Set(lit).size).toBe(1);
    for (const c of ((await overlayJSON()) as { champions: OverlayChamp[] }).champions) {
      await new Promise((r) => setImmediate(r));
      const paths = SEEN.map((enemies) => plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items: [], level: 6, t: 200, gold: 0, enemies }, taken: [] }));
      const tank = paths.map((p) => p.swaps.some((x) => x.label === "Vs tanks"));
      expect(new Set(tank).size, `${c.id}: ${tank}`).toBe(1);
    }
  }, 300_000);

  it("reads every champion about as tanky at the start as with the build it usually ends on", () => {
    const names = Object.keys(breakpointData.habit);
    expect(names.length).toBeGreaterThan(170);
    for (const champ of names) {
      const at = (level: number, items: number[]) => { const s = enemyStats([{ champ, level, items }])!; return s.got[0] / s.usual[0]; };
      const early = at(1, []), parts = at(4, [1036, 1042, 1001]);
      // attack parts say a little less health is coming, never a different kind of champion
      expect(Math.abs(early - parts), `${champ}: ${early} ${parts}`).toBeLessThan(0.12);
      const end = breakpointData.habit[champ as "ahri"][0];
      // who ends 600+ health over a typical enemy's items reads tanky from the first minute, a glass cannon never does
      if (end > 600) expect(early, champ).toBeGreaterThan(1.05);
      if (end < -400) expect(early, champ).toBeLessThan(1);
    }
  });

  it("knows each item's health, armor and magic resist in the live mode, not another mode's copy", () => {
    const STAT = ["FlatHPPoolMod", "FlatArmorMod", "FlatSpellBlockMod"] as const;
    const at = (p: string) => new URL(`../../public/assets/${p}`, import.meta.url);
    const version = (JSON.parse(readFileSync(at("manifest.json"), "utf8")) as { ddragon_version: string }).ddragon_version;
    const live = (JSON.parse(readFileSync(at(`dd/${version}/data/en_US/item.json`), "utf8")) as { data: Record<string, { stats: Record<string, number> }> }).data;
    const rows = breakpointData.items as unknown as Record<string, number[]>;
    const known = Object.keys(live).filter((id) => Number(id) < 10_000 && rows[id]);
    const off = known.filter((id) => STAT.some((s, j) => (live[id].stats[s] ?? 0) !== rows[id][j]));
    expect(known.length).toBeGreaterThan(200);
    // a new patch moves a few items until the file is rebuilt; another mode's copies were off on 50
    expect(off.length, off.join(" ")).toBeLessThan(20);
  });
});

describe("one item to sell at a time (fullBuildSwap, sellMismatch)", () => {
  // Archive check 2026-12-27: with a full build the swap said to sell Spirit Visage for Bandlepipes, and the off-type
  // rule said to sell Titanic Hydra for the same Bandlepipes.
  it("names one owned item to sell for Next, whatever your gold", async () => {
    const champ = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions.find((c) => c.id === "TahmKench")!;
    const kinds = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const items = [3084, 3111, 3065, 4633, 3068, 3748];
    const foes: [string, number[]][] = [["Lux", [6617, 6621, 3006, 3504, 6032]], ["Malphite", [3084, 6664, 3153, 2504, 3006, 3067]], ["Tristana", [3153, 3008, 6675, 3036, 6672, 3072]], ["Vi", [6676, 3084, 2501, 3036, 3153, 6672]], ["Leblanc", [6655, 3158, 4645, 3089, 3137, 3102]]];
    const enemies = foes.map(([c, l]) => ({ champ: c, items: l, level: 18 }));
    for (const gold of [0, 500, 1000, 1500, 2000, 2110, 2500, 3500]) {
      const out = plan({ champ, kinds, picks, fit, taken: [1353, 1329, 1041, 1053], game: { champ: champ.id, items, level: 18, t: 1200, gold, enemies } });
      const sold = new Set([...out.tips.filter((t) => t.kind === "sell").map((t) => t.item!), ...out.swaps.map((s) => (s.replaces ? ownedId(itemId(s.replaces.icon)) : 0)).filter((i) => items.includes(i))]);
      expect(sold.size, `${gold} gold: ${[...sold]}`).toBeLessThanOrEqual(1);
    }
  }, 300_000);
});

describe("what a full build sells for a counter (fullBuildSwap)", () => {
  // Both were told on the same enemies to sell the item their path listed last: Ahri her only magic penetration (Void
  // Staff), Mordekaiser his Rabadon's Deathcap (Nico's game, 2026-12-28)
  const foes: [string, number[]][] = [["Smolder", [6697, 3508, 3161, 3031, 3072]], ["Zac", [3084, 3065, 3916, 2502, 3008, 6665]], ["Sion", [3084, 3111, 3068, 2502, 3075, 6665]], ["Fizz", [3100, 4645, 3118, 3157, 3089]], ["Renata", [4005, 6620, 3158, 2530, 3165, 3504]]];
  const ahri = [2503, 3008, 3089, 3042, 3135, 3165], ahriAugs = [1004, 1180, 3060, 1205];
  const sells = async (id: string, items: number[], taken: number[], allies: { champ: string; items: number[]; level: number }[] = []) => {
    const champ = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions.find((c) => c.id === id)!;
    const kinds = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const out = plan({ champ, kinds, picks, fit, taken, game: { champ: id, items, level: 18, t: 1100, gold: 4000, dead: true, allies, enemies: foes.map(([c, l]) => ({ champ: c, items: l, level: 18 })) } });
    return out.tips.filter((t) => t.kind === "sell").map((t) => t.item!);
  };
  const score = (id: string, i: number) => itemScore(id, i)?.score ?? Infinity;
  it("sells the item the champion's own games score lowest", async () => {
    const items = [3116, 3111, 4633, 3089, 3146, 2510];
    const sold = await sells("Mordekaiser", items, [2005, 2077, 3116, 1044]);
    expect(sold).toHaveLength(1);
    for (const i of items.filter((x) => x !== 3111)) expect(score("Mordekaiser", sold[0]), `sold ${sold[0]} over ${i}`).toBeLessThanOrEqual(score("Mordekaiser", i));
  }, 300_000);
  it("never sells the only penetration item, nor the team's only anti-heal against healers", async () => {
    const alone = await sells("Ahri", ahri, ahriAugs);
    expect(alone).not.toContain(3135);
    expect(alone).not.toContain(3165);
    // a teammate's Morellonomicon covers the team: hers, her lowest-scoring item, can go
    expect(await sells("Ahri", ahri, ahriAugs, [{ champ: "Lux", items: [3165], level: 18 }])).toEqual([3165]);
  }, 300_000);
});
