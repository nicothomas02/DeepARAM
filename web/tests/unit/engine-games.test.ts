import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { plan, rankAugments, augmentConflict, itemId, ownedId, itemRules, QUEST_ITEMS, TEAR_ITEMS, type Fit, type Kinds, type OverlayChamp, type Picks, type Plan, type GameState } from "@/lib/engine/build-engine";
import { feed } from "./feed";

// Synthetic full games for LOGIC testing only (Nico 2026-11-28: "simulate games with realistic stats to test things").
// Each game plays one champion minute by minute: levels, legendary buy times and game length follow the real
// distributions below, augments come at levels 1/7/11/15 as three offered cards from the champion's own Mayhem pool
// (weighted by its real pick rate), the player follows the engine's augment and Next most of the time and detours to
// the champion's own situational or later items otherwise, and five random enemies build their own cards on the same
// clock. Every plan along the way is checked for contradictions (strict) and for flip-flops (counted, reported).
// Never used to judge win rates or weights: those stay on real games (correlation and no-assumption rules).
//
// Real timing distributions (12,570 players of the owner's archived Mayhem lobbies, all ten players, patches 16.1-16.23,
// aggregates only): level at each minute and the time of the 1st-6th finished legendary as 10th/50th/90th percentiles,
// game length 765 / 1,054 / 1,408 s.
// ENGINE_GAMES = games per champion (default 1, ~1.5k plans); ENGINE_GAMES_OUT = write the flag report there.

const LEVEL_BY_MIN: [number, number, number][] = [[1, 1, 1], [3, 3, 3], [4, 4, 4], [5, 5, 5], [6, 6, 7], [7, 7, 8], [8, 8, 9], [9, 9, 10], [9, 10, 11],
  [10, 11, 12], [11, 12, 13], [12, 13, 14], [13, 14, 15], [14, 14, 15], [14, 15, 16], [15, 16, 17], [16, 17, 18], [17, 18, 18], [17, 18, 18]];
const LEGENDARY_AT: [number, number, number][] = [[176, 238, 347], [382, 491, 617], [582, 716, 850], [761, 897, 1004], [889, 1035, 1157], [943, 1119, 1292]];
const LENGTH: [number, number, number] = [765, 1054, 1408];
const AUGMENT_LEVELS = [1, 7, 11, 15];
const GAMES = Number(process.env.ENGINE_GAMES ?? 1);

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A value at percentile u (0-1) from 10th/50th/90th percentiles, linear between and a little past them. */
const at = ([a, b, c]: [number, number, number], u: number) => (u < 0.5 ? a + (b - a) * ((u - 0.1) / 0.4) : b + (c - b) * ((u - 0.5) / 0.4));

type Moment = { champ: OverlayChamp; input: Parameters<typeof plan>[0]; out: Plan; bought: number | null; newAug: boolean; game: number };
type Flags = Map<string, string[]>;

async function load() {
  const champs = ((await feed(overlayGET)) as { champions: OverlayChamp[] }).champions;
  const k = (await feed(kindsGET)) as Kinds, picks = (await feed(picksGET)) as Picks, fit = (await feed(fitGET)) as Fit;
  return { champs, k, picks, fit };
}

async function playGames({ champs, k, picks, fit }: Awaited<ReturnType<typeof load>>, flags: Flags) {
  const flag = (kind: string, s: string) => { const l = flags.get(kind) ?? []; l.push(s); flags.set(kind, l); };
  const legend = (id: number) => (k.recipes[String(ownedId(id))]?.[1] ?? 0) >= 2000 && !k.boots.includes(ownedId(id));
  const ids = (list?: { icon: string | null }[]) => (list ?? []).map((x) => itemId(x.icon)).filter((i) => i > 0 && k.recipes[i]);
  const moments: Moment[] = [];
  let g = 0;
  // every champion plays its games synchronously for about a second; all of them in one block ran past vitest's 60 s
  // RPC limit ("Timeout calling onTaskUpdate", CI 2026-12-19), so hand the worker its event loop back between champions
  for (const [ci, c] of champs.entries()) {
    await new Promise((r) => setImmediate(r));
    for (let n = 0; n < GAMES; n++) {
      g++;
      const r = rng(ci * 1009 + n * 7919 + 17);
      const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
      const ck = Object.keys(picks.champions).find((x) => x.toLowerCase() === c.id.toLowerCase());
      const pool = (ck ? picks.champions[ck] : []).map((x) => ({ id: x[0], w: Math.max(x[5] ?? 0.01, 0.002) }));
      const others = champs.filter((x) => x !== c);
      const enemies = Array.from({ length: 5 }, () => pick(others));
      const allies = Array.from({ length: 4 }, () => pick(others));
      const uLevel = r(), uBuy = r(), length = at(LENGTH, r());
      const buyAt = LEGENDARY_AT.map((q) => at(q, Math.min(0.95, Math.max(0.05, uBuy + (r() - 0.5) * 0.2))));
      const enemyBuy = enemies.map(() => r());
      // each enemy takes four cards from its own pool, weighted by pick rate (so enemy Big Brain / Don't Change the
      // Channel light the shield answers as they would in a real game), one at each augment level
      const enemyAugs = enemies.map((e) => {
        const ek = Object.keys(picks.champions).find((x) => x.toLowerCase() === e.id.toLowerCase());
        const ep = (ek ? picks.champions[ek] : []).map((x) => ({ id: x[0], w: Math.max(x[5] ?? 0.01, 0.002) }));
        const got: number[] = [];
        while (got.length < AUGMENT_LEVELS.length && got.length < ep.length) {
          const cand = ep.filter((p) => !got.includes(p.id));
          let x = r() * cand.reduce((s0, p) => s0 + p.w, 0);
          got.push((cand.find((p) => (x -= p.w) <= 0) ?? cand[cand.length - 1]).id);
        }
        return got;
      });
      const detours = [...ids(c.situational), ...ids(c.rest), ...(c.laterSlots ?? []).flatMap((s) => ids(s.items))];
      const taken: number[] = [], seen: number[] = [], items: number[] = [];
      let boughtLeg = 0, prev: Plan | null = null;
      for (let t = 60; t <= length; t += 60) {
        const minute = Math.min(LEVEL_BY_MIN.length - 1, Math.floor(t / 60));
        const level = Math.max(1, Math.min(18, Math.round(at(LEVEL_BY_MIN[minute], uLevel))));
        // augments: three cards from the pool, weighted by pick rate; the player follows the engine's pick 75% of the time
        let newAug = false;
        while (taken.length < AUGMENT_LEVELS.length && level >= AUGMENT_LEVELS[taken.length]) {
          const left = pool.filter((p) => !taken.includes(p.id) && !seen.includes(p.id));
          const offer: number[] = [];
          while (offer.length < 3 && offer.length < left.length) {
            const cand = left.filter((p) => !offer.includes(p.id));
            let x = r() * cand.reduce((s, p) => s + p.w, 0);
            const chosen = cand.find((p) => (x -= p.w) <= 0) ?? cand[cand.length - 1];
            offer.push(chosen.id);
          }
          if (!offer.length) break;
          const ranked = rankAugments(picks, c.id, taken, { seen });
          const best = ranked.find((a) => offer.includes(a.id) && !augmentConflict(picks, taken, a.id));
          const at0 = `${c.id} g${g} t${t} taken ${taken} offer ${offer}`;
          if (best && taken.includes(best.id)) flag("ranked an augment already taken", at0);
          const choice = best && r() < 0.75 ? best.id : pick(offer);
          if (augmentConflict(picks, taken, choice) && best) flag("info: player took a conflicting card", at0);
          seen.push(...offer);
          taken.push(choice);
          newAug = true;
        }
        const enemyState = enemies.map((e, i) => {
          const done = LEGENDARY_AT.filter((q) => at(q, enemyBuy[i]) <= t).length;
          return { champ: e.id, items: ids(e.items).filter((x) => legend(x)).slice(0, done), level, augments: enemyAugs[i].filter((_, j) => level >= AUGMENT_LEVELS[j]) };
        });
        const game: GameState = { champ: c.id, items: [...items], level, t, gold: Math.floor(r() * 2500), dead: r() < 0.3,
          enemies: enemyState, allies: allies.map((a) => ({ champ: a.id, level })) };
        const input = { champ: c, kinds: k, picks, fit, game, taken: [...taken] };
        const out = plan(input);
        // a buy happens when this minute passes the next legendary time: engine's Next 80%, else a detour of the card
        let bought: number | null = null;
        if (boughtLeg < 6 && t >= buyAt[boughtLeg] && items.length < 6) {
          const nx = out.next.map((x) => itemId(x.icon)).find((i) => legend(i));
          const rules = itemRules(k, taken);
          const ok = (i: number) => !items.some((o) => ownedId(o) === ownedId(i) || rules.clash(o, i) && !(TEAR_ITEMS.has(ownedId(o)) && TEAR_ITEMS.has(ownedId(i))));
          const det = detours.filter((i) => legend(i) && ok(i));
          const buy = nx !== undefined && r() < 0.8 ? nx : det.length ? pick(det) : nx;
          if (buy !== undefined && ok(buy)) { items.push(buy); bought = buy; boughtLeg++; }
        }
        // boots once the first legendary is in, when the path has boots
        const boots = out.path.map((x) => itemId(x.icon)).find((i) => k.boots.includes(ownedId(i)));
        if (boots && boughtLeg >= 1 && !items.some((i) => k.boots.includes(ownedId(i))) && items.length < 6) items.push(boots);
        moments.push({ champ: c, input, out, bought, newAug, game: g });
        prev = out;
      }
      void prev;
    }
  }
  return moments;
}

let cache: Promise<{ moments: Moment[]; flags: Flags; k: Kinds; picks: Picks; fit: Fit }> | null = null;
const games = () => (cache ??= (async () => {
  const d = await load();
  const flags: Flags = new Map();
  return { moments: await playGames(d, flags), flags, k: d.k, picks: d.picks, fit: d.fit };
})());

describe("synthetic full games (logic only)", () => {
  it("plays enough moments to mean something", async () => {
    const { moments } = await games();
    expect(moments.length).toBeGreaterThan(1000);
  }, 600_000);

  it("never contradicts itself within a plan", async () => {
    const { moments, k } = await games();
    const bad: string[] = [];
    for (const m of moments) {
      const { out, input } = m;
      const path = out.path.map((x) => ownedId(itemId(x.icon)));
      const owned = new Set(input.game.items.map(ownedId));
      const at = `${m.champ.id} g${m.game} t${input.game.t} lv${input.game.level} items ${input.game.items} taken ${input.taken} path ${path}`;
      if (path.length > 6 || new Set(path).size !== path.length) bad.push(`path size/dupes: ${at}`);
      for (const n of out.next) if (owned.has(ownedId(itemId(n.icon)))) bad.push(`Next owned ${itemId(n.icon)}: ${at}`);
      for (const t of out.tips) if (t.kind === "sell" && path.includes(ownedId(t.item!))) bad.push(`sells ${t.item} the path keeps: ${at}`);
      for (const t of out.tips) if (t.kind === "sell" && !owned.has(ownedId(t.item!))) bad.push(`sells ${t.item} not owned: ${at}`);
      const legOwned = [...owned].filter((i) => (k.recipes[String(i)]?.[1] ?? 0) >= 2000 && !k.boots.includes(i));
      // an owned item leaves the path only as the one off-type item sellMismatch drops, or the one a full-build swap
      // sells (fullBuildSwap), and then the sell tip names it whenever it fires
      const dropped = legOwned.filter((i) => !path.includes(i));
      if (legOwned.length <= 6 && dropped.length > (out.rules.includes("sellMismatch") ? 1 : 0) + (out.rules.includes("fullBuildSwap") ? 1 : 0)) bad.push(`owned ${dropped} missing from path: ${at}`);
      if (out.rules.includes("fullBuildSwap")) for (const t of out.tips) if (t.kind === "sell" && !dropped.includes(ownedId(t.item!)) && !k.boots.includes(ownedId(t.item!))) bad.push(`full-build swap sells ${t.item}, not the item it replaces: ${at}`);
      for (const s of out.swaps) if (owned.has(ownedId(itemId(s.item.icon)))) bad.push(`swap to owned ${itemId(s.item.icon)}: ${at}`);
    }
    expect(bad.slice(0, 20)).toEqual([]);
  }, 600_000);

  it("gold and being dead never change the path, only tips", async () => {
    const { moments, k, picks, fit } = await games();
    const bad: string[] = [];
    for (const m of moments.filter((_, i) => i % 4 === 1)) {
      const p0 = m.out.path.map((x) => itemId(x.icon)).join();
      for (const g of [{ gold: 0, dead: false }, { gold: 6000, dead: true }]) {
        const p1 = plan({ ...m.input, kinds: k, picks, fit, game: { ...m.input.game, ...g } }).path.map((x) => itemId(x.icon)).join();
        if (p1 !== p0) bad.push(`${m.champ.id} g${m.game} t${m.input.game.t} items ${m.input.game.items} taken ${m.input.taken} gold ${m.input.game.gold}->${g.gold}: ${p0} -> ${p1}`);
      }
    }
    expect(bad.slice(0, 20)).toEqual([]);
  }, 600_000);

  it("reports flip-flops between consecutive minutes (soft)", async () => {
    const { moments, flags } = await games();
    const flag = (kind: string, s: string) => { const l = flags.get(kind) ?? []; l.push(s); flags.set(kind, l); };
    const idsOf = (p: Plan) => p.path.map((x) => ownedId(itemId(x.icon)));
    for (let i = 2; i < moments.length; i++) {
      const [a, b, c] = [moments[i - 2], moments[i - 1], moments[i]];
      if (a.game !== c.game) continue;
      const at = `${c.champ.id} g${c.game} t${b.input.game.t}->${c.input.game.t} items ${c.input.game.items} taken ${c.input.taken}`;
      // nothing of yours changed between b and c: no buy at b, no new augment at c
      const quiet = b.bought === null && !c.newAug;
      if (!quiet) continue;
      const pb = idsOf(b.out), pc = idsOf(c.out);
      const enemyChanged = JSON.stringify(b.input.game.enemies?.map((e) => [e.items, e.augments])) !== JSON.stringify(c.input.game.enemies?.map((e) => [e.items, e.augments]));
      const levelChanged = b.input.game.level !== c.input.game.level;
      if (pb.join() !== pc.join()) {
        const setSame = [...pb].sort().join() === [...pc].sort().join();
        const cause = enemyChanged ? "enemy items or augments" : levelChanged ? "level" : "nothing (time/gold/dead only)";
        flag(`path ${setSame ? "reordered" : "changed"} with no buy or augment (${cause})`, `${at} ${pb} -> ${pc}`);
      }
      if ((b.out.switched?.style ?? "") !== (c.out.switched?.style ?? "")) flag("build switch changed with no buy or augment", `${at} ${b.out.switched?.style} -> ${c.out.switched?.style}`);
      // a quest left short: allowed when your items leave no room or another augment's rush holds the slot, so counted
      for (const [q, req] of Object.entries(QUEST_ITEMS)) if (c.input.taken.includes(Number(q)) && req.some((x) => pc.includes(x)) && !req.every((x) => pc.includes(x))) flag(`quest ${q} short (no room or a rush holds the slot)`, `${at} ${pc}`);
      // A -> B -> A: Next[0] goes away and comes straight back
      const n = (m: Moment) => (m.out.next[0] ? ownedId(itemId(m.out.next[0].icon)) : 0);
      if (a.bought === null && !b.newAug && n(a) && n(a) === n(c) && n(b) !== n(a)) flag("Next flip-flops A -> B -> A", `${at} ${n(a)} -> ${n(b)} -> ${n(c)}`);
    }
    const report = Object.fromEntries([...flags].map(([kd, l]) => [kd, { n: l.length, champions: new Set(l.map((s) => s.split(" ")[0])).size, ex: l.slice(0, 6) }]));
    console.log(JSON.stringify({ moments: moments.length, games: new Set(moments.map((m) => m.game)).size, report }, null, 1));
    if (process.env.ENGINE_GAMES_OUT) writeFileSync(process.env.ENGINE_GAMES_OUT, JSON.stringify({ moments: moments.length, flags: Object.fromEntries([...flags]) }));
    expect(moments.length).toBeGreaterThan(0);
  }, 600_000);
});
