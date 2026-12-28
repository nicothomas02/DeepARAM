import { describe, expect, it } from "vitest";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { plan, itemId, itemRules, ownedId, itemWorth, RULES, type Fit, type Kinds, type OverlayChamp, type Picks, type Plan, type GameState } from "@/lib/engine/build-engine";

// Engine regression suite (2026-11-25): every champion plays a seeded game (augments from its own pool, buys from its
// own path with off-path detours, random enemies and allies), and every plan along the way must keep the engine's
// promises. These hold whatever the day's data says, so a data refresh can't break them but an engine change can.

// Each feed builds synchronously for seconds (overlay and augment picks about 10 s each locally, 1.7x that on CI). Loaded
// back to back they ran as one block past vitest's 60 s RPC limit ("Timeout calling onTaskUpdate") with every test
// green, so hand the worker its event loop back before and after each one.
const tick = () => new Promise((r) => setImmediate(r));
const once = (get: () => Response) => { let p: Promise<unknown> | null = null; return () => (p ??= (async () => { await tick(); const j = await get().json(); await tick(); return j; })()); };
const overlayJSON = once(overlayGET), kindsJSON = once(kindsGET), picksJSON = once(picksGET), fitJSON = once(fitGET);

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Step = { input: Parameters<typeof plan>[0]; out: Plan; champ: OverlayChamp };
let cache: Promise<{ steps: Step[]; k: Kinds }> | null = null;

/** One seeded game per champion: 7 shop visits, an augment at levels 1/7/11/15, a buy per visit. */
function games() {
  return (cache ??= (async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const steps: Step[] = [];
    for (const [ci, c] of champs.entries()) {
      await new Promise((r) => setImmediate(r)); // let the test worker answer vitest between champions
      const r = rng(ci + 1);
      const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
      const ck = Object.keys(picks.champions).find((x) => x.toLowerCase() === c.id.toLowerCase());
      const pool = (ck ? picks.champions[ck] : []).slice(0, 15).map((x) => x[0]);
      const others = champs.filter((x) => x !== c);
      const enemies = Array.from({ length: 5 }, () => pick(others));
      const allies = Array.from({ length: 4 }, () => pick(others)).map((a) => ({ champ: a.id, level: 10 }));
      const ids = (list?: { icon: string | null }[]) => (list ?? []).map((x) => itemId(x.icon)).filter((i) => i > 0 && k.recipes[i]);
      const route = [...ids(c.items), ...(c.laterSlots ?? []).map((s) => ids(s.items)[0]).filter(Boolean)];
      const detours = [...ids(c.situational), ...ids(c.rest)];
      const taken: number[] = [];
      const items: number[] = [];
      for (let v = 0; v < 7; v++) {
        const level = 1 + v * 2.5;
        if (pool.length && [1, 7, 11, 15].some((l) => level >= l && taken.length < [1, 7, 11, 15].indexOf(l) + 1)) {
          const a = pick(pool.filter((x) => !taken.includes(x)));
          if (a !== undefined) taken.push(a);
        }
        const game: GameState = {
          champ: c.id, items: [...items], gold: Math.floor(r() * 4000), level: Math.round(level), dead: r() < 0.5, t: 60 + v * 150,
          enemies: enemies.map((e, i) => ({ champ: e.id, items: ids(e.items).slice(0, Math.min(v, 3)), level: Math.round(level) + (i % 2) })),
          allies,
        };
        const input = { champ: c, kinds: k, picks, fit, game, taken: [...taken] };
        steps.push({ input, out: plan(input), champ: c });
        // buy: the route's next item, or (1 in 4) a detour
        const nextBuy = r() < 0.25 && detours.length ? pick(detours) : route.find((i) => !items.includes(i));
        // the shop won't sell a second item of a limit group you hold (Terminus with Lord Dominik's), so neither does the
        // simulated player (2026-11-27: the 16.23 refresh made Terminus one of Ashe's detours)
        const rules0 = itemRules(k);
        if (nextBuy !== undefined && items.length < 6 && !items.includes(nextBuy) && !items.some((o) => rules0.clash(o, nextBuy))) items.push(nextBuy);
      }
    }
    return { steps, k };
  })());
}

describe("engine regression suite (every champion, seeded games)", () => {
  it("plays enough games to mean something", async () => {
    const { steps } = await games();
    expect(steps.length).toBeGreaterThan(1000);
  }, 120_000);

  it("is deterministic: the same game gives the same plan", async () => {
    const { steps } = await games();
    for (const s of steps.filter((_, i) => i % 7 === 3)) expect(JSON.stringify(plan(s.input))).toBe(JSON.stringify(s.out));
  }, 120_000);

  it("keeps the path whole: at most six items, none twice, no two of one limit group, owned items never dropped for nothing", async () => {
    const { steps, k } = await games();
    // Two different Tear items may share a path (engine 1.4.10, Nico 2026-11-27: Archangel's turns into Seraph's, then a
    // new Tear stacks; lib/engine/build-engine.ts TEAR_ITEMS). The same Tear item twice is still caught by the Set check.
    const tears = new Set([3003, 3004, 3119, 2526]);
    const rulesFor = (taken: number[]) => { const r0 = itemRules(k, taken); return { clash: (a: number, b: number) => !(tears.has(ownedId(a)) && tears.has(ownedId(b)) && ownedId(a) !== ownedId(b)) && r0.clash(a, b) }; };
    for (const { input, out } of steps) {
      const p = out.path.map((x) => itemId(x.icon));
      const at = `${input.game.champ} items ${input.game.items} taken ${input.taken}`;
      expect(p.length, at).toBeLessThanOrEqual(6);
      expect(new Set(p).size, at).toBe(p.length);
      for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) expect(rulesFor(input.taken).clash(p[i], p[j]), `${at}: ${p[i]} + ${p[j]}`).toBe(false);
      expect(out.coreLen, at).toBeLessThanOrEqual(p.length);
    }
  }, 120_000);

  it("Next only names items the path shows and you don't own", async () => {
    const { steps } = await games();
    for (const { input, out } of steps) {
      const p = new Set(out.path.map((x) => itemId(x.icon)));
      const owned = new Set(input.game.items.map((i) => i % 10000));
      for (const n of out.next) {
        const id = itemId(n.icon);
        expect(owned.has(id), `${input.game.champ} owns Next ${id}`).toBe(false);
        if (RULES.pathOrder.on) expect(p.has(id), `${input.game.champ} items ${input.game.items} taken ${input.taken} enemies ${input.game.enemies?.map((e) => e.champ)} Next ${id} not in path ${[...p]} rules ${out.rules}`).toBe(true);
      }
    }
  }, 120_000);

  it("only reports rules that exist and are on", async () => {
    const { steps } = await games();
    for (const { out } of steps) for (const r of out.rules) expect(RULES[r]?.on, r).toBe(true);
  }, 120_000);

  it("every hover reason matches the rule that made it", async () => {
    const { steps } = await games();
    const kinds = new Set<string>();
    for (const { input, out } of steps) {
      const at = `${input.game.champ} taken ${input.taken}`;
      for (const s of out.swaps) {
        kinds.add(s.kind);
        expect(s.why.length, at).toBeGreaterThan(0);
        if (s.kind === "kit") expect(out.rules.some((r) => r === "ccCounters" || r === "vowPartner" || r === "shieldReaver" || r === "kitHealers" || r === "enemyAnswers"), at).toBe(true);
        if (s.kind === "proven") expect(out.rules, at).toContain("provenCounters");
        if (s.kind === "kit" && itemId(s.item.icon) === 3109) expect(s.why, at).toMatch(/^Pledge to /);
      }
      for (const l of out.lit) expect(l.why.length, at).toBeGreaterThan(0);
      for (const p of out.pointers) expect(p.why.length, at).toBeGreaterThan(0);
      for (const b of out.breakpoints) {
        expect(b.why, at).toMatch(/^Enemy (armor|magic resist|health) heading for about \d+/);
        expect(b.passed, at).toBe(b.value >= b.threshold);
      }
      if (out.breakpoints.some((b) => b.passed)) expect(out.rules, at).toContain("breakpoints");
      for (const t of out.timing) expect(t.because.length, at).toBeGreaterThan(0);
      const owned = new Set(input.game.items.map((i) => i % 10000));
      for (const t of out.tips) {
        if (t.kind === "sell") expect(owned.has(t.item!), `${at}: sells ${t.item} it doesn't own`).toBe(true);
        // a Stat Bonus or elixir before the build is done only when the next item can't come in time (fullBuildShop)
        if ((t.kind === "anvil" || t.kind === "elixir") && out.next.length) expect(t.text, at).toMatch(/^That finishes your build|^Worth more now than its gold toward your build/);
      }
      if (out.rules.includes("converterItems") || out.rules.includes("leanIn") || out.rules.includes("augmentRush")) expect(input.taken.length, at).toBeGreaterThan(0);
    }
    expect(kinds.size).toBeGreaterThan(0);
  }, 120_000);

  // Until 2026-12-25 this suite checked that no augment moved an item most players keep (mustHave) out of the core. How
  // many keep it doesn't say it's worth more, so the promise is now about worth: what an augment pulls or rushes to Next
  // is never worth less to the champion, with the augments held, than the item it moved ahead of (augmentRealGate).
  it("an augment never moves a worse item to Next", async () => {
    const { steps } = await games();
    let moved = 0;
    for (const { input, out } of steps) {
      if (!input.taken.length || out.switched || !out.next[0]) continue;
      RULES.augmentShift.on = false;
      let base: Plan;
      try { base = plan(input); } finally { RULES.augmentShift.on = true; }
      const now = itemId(out.next[0].icon), was = base.next[0] ? itemId(base.next[0].icon) : now;
      // only where the pull alone changed the order: same six items, both still to buy
      const six = (p: Plan) => p.path.map((x) => ownedId(itemId(x.icon))).sort().join();
      if (now === was || six(base) !== six(out)) continue;
      const [a, b] = [now, was].map((i) => itemWorth(input.game.champ, input.taken, i));
      if (a === null || b === null) continue;
      moved++;
      expect(a, `${input.game.champ} items ${input.game.items} taken ${input.taken}: ${now} ahead of ${was}; rules ${out.rules}`).toBeGreaterThanOrEqual(b);
    }
    expect(moved).toBeGreaterThan(0);
  }, 120_000);

  it("gold alone never changes the path (only tips)", async () => {
    const { steps } = await games();
    for (const s of steps.filter((_, i) => i % 5 === 2)) {
      const rich = plan({ ...s.input, game: { ...s.input.game, gold: (s.input.game.gold ?? 0) + 2000 } });
      expect(rich.path.map((x) => itemId(x.icon)), s.input.game.champ).toEqual(s.out.path.map((x) => itemId(x.icon)));
    }
  }, 120_000);
});

// The shop tips, played by someone who does exactly what they say (Nico 2026-12-22: "a thread pretend to use app as a
// player relying on app to make decisions"). On his recorded games the app named parts that six full slots can't hold and
// spent the same gold twice; prices here come from the recipes, not from the engine.
describe("shop tips fit the gold and six slots", () => {
  it("every champion, a starter kept, from 900 to 4,000 gold a visit", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks, fit = (await fitJSON()) as Fit;
    const cost = (i: number) => k.recipes[i]?.[1] ?? 0, kids = (i: number) => k.recipes[i]?.[2] ?? [];
    const due = (i: number, pool: number[]): number => { const j = pool.indexOf(i); if (j >= 0) { pool.splice(j, 1); return 0; } return cost(i) - kids(i).reduce((n, c) => n + cost(c) - due(c, pool), 0); };
    const bad: string[] = [];
    let buys = 0;
    for (const [ci, c] of champs.entries()) {
      await tick();
      const r = rng(ci + 77);
      let items = [r() < 0.5 ? 3177 : 3112], gold = 500; // Guardian's Blade or Orb
      for (let v = 0; v < 12; v++) {
        gold += 900 + Math.floor(r() * 3100);
        const level = Math.min(18, 3 + v + Math.floor(v / 2));
        const p = plan({ champ: c, kinds: k, picks, fit, taken: [], game: { champ: c.id, t: 120 + v * 90, level, dead: true, gold, items, enemies: [], allies: [], skills: [1, 1, 1, 0] } as GameState });
        let left = gold, inv = [...items];
        for (const t of p.tips.filter((x) => x.kind === "sell")) { const j = inv.indexOf(t.item! % 10000); if (j < 0) bad.push(`${c.id}: sells ${t.item}, not held`); else { inv.splice(j, 1); left += Math.round(cost(t.item! % 10000) * 0.7); } }
        for (const t of p.tips) {
          if (t.kind === "anvil") left -= 750;
          if (t.kind === "elixir") left -= 500;
          if (t.kind !== "buy") continue;
          for (const id of [t.item, t.item2].filter((x): x is number => x != null).map(ownedId)) {
            const pool = [...inv];
            left -= cost(id) - kids(id).reduce((n, x) => n + cost(x) - due(x, pool), 0);
            if (pool.length >= 6) bad.push(`${c.id}: buys ${k.recipes[id]?.[0]} with six slots full (${inv.map((i) => k.recipes[i]?.[0]).join(", ")})`);
            inv = [...pool, id];
            buys++;
          }
        }
        if (left < 0) bad.push(`${c.id} level ${level}: ${gold} gold, ${-left} short: ${p.tips.filter((t) => ["buy", "sell", "anvil", "elixir"].includes(t.kind)).map((t) => t.text).join(" | ")}`);
        items = inv;
        gold = Math.max(0, left);
      }
    }
    expect(buys).toBeGreaterThan(champs.length * 5);
    expect(bad).toEqual([]);
  }, 120_000);
});
