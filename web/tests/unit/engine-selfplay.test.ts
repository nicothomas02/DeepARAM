import { describe, expect, it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import * as E from "@/lib/engine/build-engine";
import type { Fit, GameState, Kinds, OverlayChamp, Picks, Plan, RankedAugment } from "@/lib/engine/build-engine";
import { teamEdge, rankPicks, type TeamFitData } from "@/lib/team-fit-score";
import { AUGMENT_LEVELS, GAME_LENGTH, at, cardPool, drawCard, drawScreen, legendaryAt, levelAt, rng, screenTier, shuffle, type Rng } from "@/lib/practice-game";

// Self-play (Nico 2026-11-28: "run practice games automatically constantly to find new test cases and bugs"). Plays the
// owner's practice game (scripts/practice-sim) headless with the same mechanics (lib/practice-game.ts): champion select,
// four augment screens drawn from the champion's own pool by the engine's tier odds and offer weights, one reroll per
// card, and the item path on the real level and buy clock. Two players: "engine" follows every call (Take, Reroll, Next)
// to see where the engine leads itself; "random" takes and rerolls at random and detours to off-path items, to reach
// states the engine wouldn't. Every call is checked; a failed check is saved as a case in the practice page's Flag format
// (replay with scripts/practice-sim/replay-flag.ts).
//
// Strict checks fail the test; soft ones (flip-flops, thin pools) are counted in the report. LOGIC testing only: no win
// rates or weights are judged here (correlation and no-assumption rules).
//
// ENGINE_SELFPLAY_GAMES (default 24), ENGINE_SELFPLAY_SEED (default 1), ENGINE_SELFPLAY_OUT = folder for cases +
// summary.md, ENGINE_SELFPLAY_STEPS = write every moment as an engine-sanity row ({g, champ, taken, game}) to this file,
// ENGINE_SELFPLAY_REPORT_ONLY=1 = report strict failures without failing (the nightly run, .github/workflows/selfplay.yml).

const GAMES = Number(process.env.ENGINE_SELFPLAY_GAMES ?? 24);
const SEED = Number(process.env.ENGINE_SELFPLAY_SEED ?? 1);
const OUT = process.env.ENGINE_SELFPLAY_OUT;
const STEPS = process.env.ENGINE_SELFPLAY_STEPS;
/** The nightly run reports instead of failing: a strict failure there is read by the thread that runs it. */
const REPORT_ONLY = process.env.ENGINE_SELFPLAY_REPORT_ONLY === "1";
/** About 0.6 s a game on a laptop; GitHub runners are slower, so allow 3 s a game (at least 15 minutes). */
const TIMEOUT = Math.max(900_000, GAMES * 3_000);

type Data = { champs: OverlayChamp[]; k: Kinds; picks: Picks; fit: Fit & TeamFitData };
type Case = Record<string, unknown> & { check: string; strict: boolean; champ: string; g: number };
// Engine options that only newer engines take (offerWeightsFor and rerollAdvice's champ, engine 1.4.26+ / PR #814).
const Ex = E as unknown as { offerWeightsFor?: (p: Picks, champ?: string) => (id: number) => number };

async function load(): Promise<Data> {
  const champs = ((await overlayGET().json()) as { champions: OverlayChamp[] }).champions;
  return { champs, k: (await kindsGET().json()) as Kinds, picks: (await picksGET().json()) as Picks, fit: (await fitGET().json()) as Fit & TeamFitData };
}

async function play(d: Data) {
  const { champs, k, picks, fit } = d;
  const cases: Case[] = [];
  const soft = new Map<string, number>();
  const steps: { g: number; champ: string; taken: number[]; game: GameState }[] = [];
  const byId = new Map(champs.map((c) => [c.id, c]));
  const roster = champs.map((c) => c.id).filter((a) => fit.champions[a] && E.keyIn(picks.champions, a));
  const tierOf = (id: number) => picks.augments[id]?.[1] ?? "";
  const cost = (id: number) => k.recipes[String(E.ownedId(id))]?.[1] ?? 0;
  const legend = (id: number) => cost(id) >= 2000 && !k.boots.includes(E.ownedId(id));
  const ids = (l?: { icon: string | null }[]) => (l ?? []).map((x) => E.itemId(x.icon)).filter((i) => i > 0 && k.recipes[i]);
  let moments = 0, screens = 0, rerolls = 0;

  for (let g = 1; g <= GAMES; g++) {
    // give the event loop a turn now and then, so vitest's worker can report progress on long runs (without it, a
    // 1,500-game run on a slow machine ends with "Timeout calling onTaskUpdate")
    if (g % 25 === 0) await new Promise((res) => setImmediate(res));
    const r: Rng = rng(SEED * 100003 + g * 7919);
    const player = g % 2 ? "engine" : "random";
    const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
    // champion select: ten champions and a bench; the engine player takes the option with the best Team score
    const deal = shuffle(roster, r);
    let mine = deal[0];
    const allies = deal.slice(1, 5), enemies = deal.slice(5, 10), bench = deal.slice(10, 14);
    const add = (check: string, strict: boolean, extra: Record<string, unknown>) => cases.push({ check, strict, champ: mine, g, player, seed: SEED, ...extra });
    const opts = rankPicks(fit, allies, [mine, ...bench]);
    for (const p of opts) if (![p.score, p.strength, p.fit].every(Number.isFinite)) add("champ select score not a number", true, { select: { mine, allies, bench, enemies }, option: p });
    if (opts.length !== new Set([mine, ...bench]).size) add("champ select dropped an option", true, { select: { mine, allies, bench, enemies }, options: opts.map((p) => p.id) });
    if (player === "engine" && opts[0]) mine = opts[0].id;
    for (const team of [[...allies, mine], enemies]) { const e = teamEdge(fit, team); if (!Number.isFinite(e) || Math.abs(e) > 0.6) add("team edge out of range", true, { team, edge: e }); }

    const champ = byId.get(mine)!, ck = E.keyIn(picks.champions, mine)!;
    const pool = picks.champions[ck].map((x) => x[0]);
    const weight = Ex.offerWeightsFor ? Ex.offerWeightsFor(picks, mine) : () => 1;
    const u = r(), uBuy = Math.min(0.95, Math.max(0.05, u + (r() - 0.5) * 0.2)), length = at(GAME_LENGTH, r());
    const enemyU = enemies.map(() => r());
    const detours = [...ids(champ.situational), ...ids(champ.rest), ...(champ.laterSlots ?? []).flatMap((s) => ids(s.items))].filter(legend);
    const taken: number[] = [], seen: number[] = [], tiers: string[] = [], items: number[] = [];
    let prev: { path: string; quiet: boolean } | null = null;

    for (let t = 0; t <= length; t += 60) {
      const level = levelAt(t, u);
      let newAug = false;
      const enemyState = enemies.map((e, i) => ({ champ: e, items: ids(byId.get(e)?.items).filter(legend).slice(0, [0, 1, 2, 3, 4, 5].filter((n) => (legendaryAt(n, enemyU[i]) ?? Infinity) <= t).length), level }));
      const game = (offer?: number[]): GameState => ({ champ: mine, items: [...items], level, t, gold: Math.floor(r() * 2500), dead: r() < 0.3,
        ...(offer ? { offer } : {}), allies: allies.map((a) => ({ champ: a, level })), enemies: enemyState });

      // augment screens due at this level
      while (taken.length < AUGMENT_LEVELS.length && level >= AUGMENT_LEVELS[taken.length]) {
        const tier = screenTier(tiers, E.TIER_ODDS, r);
        const gone = () => new Set([...taken, ...seen]);
        const cards = drawScreen(cardPool(pool, tierOf, tier, gone(), (id) => E.locked(id, taken)), weight, r).map((id) => ({ id, rerolled: false }));
        if (cards.length < 3) soft.set(`thin pool: fewer than 3 ${tier} cards left`, (soft.get(`thin pool: fewer than 3 ${tier} cards left`) ?? 0) + 1);
        if (!cards.length) break;
        screens++;
        let ranked: RankedAugment[] = [];
        for (let step = 0; step < 4; step++) {
          ranked = E.rankAugments(picks, ck, taken, { seen: [...seen], tier });
          const offerIds = cards.map((c) => c.id);
          const offered = ranked.filter((a) => offerIds.includes(a.id));
          const rerolled = cards.filter((c) => c.rerolled).map((c) => c.id);
          const ropts = { seen: [...seen], rerolled, champ: mine };
          const rr = offered.length >= 2 ? E.rerollAdvice(picks, ranked, offered, taken, ropts) : null;
          const ctx = { input: { game: game(offerIds), taken: [...taken], lucky: false }, seen: [...seen], tiers: [...tiers], screen: { tier, n: taken.length + 1, cards: cards.map((c) => ({ ...c })) },
            out: { offer: offered.map((a) => ({ id: a.id, score: a.score, deep: a.deep, conflict: a.conflict ?? null })), reroll: rr } };
          // --- augment checks
          for (const a of ranked) if (taken.includes(a.id)) add("ranked an augment already taken", true, { ...ctx, id: a.id });
          if (offered.length < offerIds.length) add("offered card missing from the ranking", true, { ...ctx, missing: offerIds.filter((id) => !offered.some((a) => a.id === id)) });
          for (const a of offered) if (a.deep > 100) add("DeepScore outside 0-100", true, { ...ctx, id: a.id });
          if (rr) {
            if (!offerIds.includes(rr.best)) add("reroll advice best card not on screen", true, ctx);
            if (rr.action === "reroll" && (rr.card === null || !offerIds.includes(rr.card))) add("reroll advice names a card not on screen", true, ctx);
            if (rr.action === "reroll" && rerolled.includes(rr.card!)) add("reroll advice rerolls a card twice", true, ctx);
            for (const [id, v] of Object.entries(rr.cards ?? {})) if (v === "reroll" && rerolled.includes(Number(id))) add("card verdict says reroll on a rerolled card", true, { ...ctx, id: Number(id) });
            const ok = offered.filter((a) => !a.conflict);
            const top = ok.length ? ok.reduce((x, y) => (y.score > x.score ? y : x)) : null;
            const bestA = offered.find((a) => a.id === rr.best);
            if (top && bestA && bestA.conflict) add("keeps a conflicting card", true, ctx);
            if (top && bestA && Math.round(bestA.score * 10) < Math.round(top.score * 10)) add("best card is not the highest score", true, { ...ctx, top: top.id });
            if (!Number.isFinite(rr.gain) || rr.beats < 0 || rr.beats > 1) add("reroll numbers not finite", true, ctx);
          }
          const ties = offered.length >= 2 ? E.nearTies(picks, ck, offered) : [];
          if (ties.some((id) => !offerIds.includes(id))) add("near tie not on screen", true, { ...ctx, ties });
          // --- the player's move: reroll a card, or take one
          const can = cards.map((c, j) => (c.rerolled ? -1 : j)).filter((j) => j >= 0);
          let j = -1;
          if (player === "engine") {
            const want = rr?.cards ? Object.entries(rr.cards).filter(([, v]) => v === "reroll").map(([id]) => Number(id)) : rr?.action === "reroll" && rr.card !== null ? [rr.card] : [];
            j = cards.findIndex((c) => want.includes(c.id) && !c.rerolled);
          } else if (can.length && r() < 0.4) j = pick(can);
          if (j < 0) {
            const choice = player === "engine" ? (rr?.best ?? offered[0]?.id ?? cards[0].id) : pick(cards).id;
            seen.push(...cards.map((c) => c.id));
            taken.push(choice); tiers.push(tier); newAug = true;
            break;
          }
          const nid = drawCard(cardPool(pool, tierOf, tier, new Set([...gone(), ...cards.map((c) => c.id)]), (id) => E.locked(id, taken)), weight, r);
          if (nid === null) { soft.set("reroll with nothing left to draw", (soft.get("reroll with nothing left to draw") ?? 0) + 1); cards[j].rerolled = true; continue; }
          seen.push(cards[j].id);
          cards[j] = { id: nid, rerolled: true };
          rerolls++;
        }
      }

      // the item plan this minute
      const input = { champ, kinds: k, picks, fit, game: game(), taken: [...taken] };
      let out: Plan;
      try { out = E.plan(input); }
      catch (e) { add("plan() threw", true, { input: { game: input.game, taken: input.taken, lucky: false }, error: String(e) }); break; }
      moments++;
      steps.push({ g, champ: mine, taken: [...taken], game: input.game });
      const path = out.path.map((x) => E.ownedId(E.itemId(x.icon)));
      const owned = new Set(items.map(E.ownedId));
      const ctx = { input: { game: input.game, taken: [...taken], lucky: false }, seen: [...seen], tiers: [...tiers], out: { path, next: out.next.map((x) => E.itemId(x.icon)), coreLen: out.coreLen, rules: out.rules, tips: out.tips } };
      // --- item checks (the strict ones of engine-games.test.ts, on the states this player reaches)
      if (path.length > 6 || new Set(path).size !== path.length) add("path too long or has duplicates", true, ctx);
      for (const n of out.next) if (owned.has(E.ownedId(E.itemId(n.icon)))) add("Next is an owned item", true, ctx);
      for (const tp of out.tips) if (tp.kind === "sell" && tp.item !== undefined && path.includes(E.ownedId(tp.item))) add("sells an item the path keeps", true, ctx);
      for (const tp of out.tips) if (tp.kind === "sell" && tp.item !== undefined && !owned.has(E.ownedId(tp.item))) add("sells an item not owned", true, ctx);
      for (const s of out.swaps) if (owned.has(E.ownedId(E.itemId(s.item.icon)))) add("swap to an owned item", true, ctx);
      const legOwned = [...owned].filter(legend);
      const dropped = legOwned.filter((i) => !path.includes(i));
      if (legOwned.length <= 6 && dropped.length > (out.rules.includes("sellMismatch") ? 1 : 0)) add("owned legendary missing from the path", true, { ...ctx, dropped });
      // soft: the path moved with nothing of yours changing (no buy, no augment)
      const key = path.join();
      if (prev && prev.quiet && !newAug && prev.path !== key) soft.set("path changed with no buy or augment", (soft.get("path changed with no buy or augment") ?? 0) + 1);

      // buys at the real legendary times: the engine player buys Next, the random one a detour 40% of the time
      let bought = false;
      const legs = items.filter(legend).length;
      const due = legendaryAt(legs, uBuy);
      if (due !== null && t >= due && items.length < 6) {
        const rules = E.itemRules(k);
        const free = (i: number) => !items.some((o) => E.ownedId(o) === E.ownedId(i) || rules.clash(o, i));
        const nx = out.next.map((x) => E.itemId(x.icon)).find((i) => legend(i) && free(i)) ?? out.path.map((x) => E.itemId(x.icon)).find((i) => legend(i) && free(i));
        const det = detours.filter(free);
        const buy = player === "random" && det.length && r() < 0.4 ? pick(det) : nx;
        if (buy !== undefined) { items.push(buy); bought = true; }
      }
      const boots = out.path.map((x) => E.itemId(x.icon)).find((i) => k.boots.includes(E.ownedId(i)));
      if (boots && items.some(legend) && !items.some((i) => k.boots.includes(E.ownedId(i))) && items.length < 6) { items.push(boots); bought = true; }
      prev = { path: key, quiet: !bought };
    }
  }
  return { cases, soft, steps, moments, screens, rerolls };
}

let cache: Promise<ReturnType<typeof play>> | null = null;
const games = () => (cache ??= load().then(play));

describe("self-play practice games (logic only)", () => {
  it("plays games end to end", async () => {
    const { moments, screens } = await games();
    expect(moments).toBeGreaterThan(GAMES * 5);
    expect(screens).toBeGreaterThan(GAMES * 2);
  }, TIMEOUT);

  it("never breaks a strict check; writes the cases and report", async () => {
    const { cases, soft, steps, moments, screens, rerolls } = await games();
    const strict = cases.filter((c) => c.strict);
    const byCheck = new Map<string, Case[]>();
    for (const c of cases) byCheck.set(c.check, [...(byCheck.get(c.check) ?? []), c]);
    const lines = [
      `# Self-play: ${GAMES} games, seed ${SEED}, engine ${E.ENGINE_VERSION}`,
      "",
      `${moments} item moments, ${screens} augment screens, ${rerolls} rerolls. ${strict.length} strict failures.`,
      "",
      "| Check | Cases | Champions | Strict |",
      "|---|---|---|---|",
      ...[...byCheck].sort((a, b) => b[1].length - a[1].length).map(([kind, l]) => `| ${kind} | ${l.length} | ${new Set(l.map((c) => c.champ)).size} | ${l[0].strict ? "yes" : "no"} |`),
      ...[...soft].map(([kind, n]) => `| ${kind} | ${n} | | no |`),
    ];
    if (OUT) {
      mkdirSync(join(OUT, "cases"), { recursive: true });
      writeFileSync(join(OUT, "summary.md"), lines.join("\n") + "\n");
      // up to 20 cases per check, each a practice-page flag (kind = the check), so replay-flag.ts reads them
      for (const [kind, l] of byCheck) l.slice(0, 20).forEach((c, i) =>
        writeFileSync(join(OUT, "cases", `${kind.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${i + 1}.json`), JSON.stringify({ v: 1, at: Date.now(), engine: E.ENGINE_VERSION, kind: c.check, note: `self-play g${c.g} seed ${SEED} (${c.player})`, ...c })));
    }
    if (STEPS) writeFileSync(STEPS, JSON.stringify(steps));
    console.log(lines.join("\n"));
    if (!REPORT_ONLY) expect(strict.slice(0, 10).map((c) => `${c.check}: ${c.champ} g${c.g}`)).toEqual([]);
  }, TIMEOUT);
});
