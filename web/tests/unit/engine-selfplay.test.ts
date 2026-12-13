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
import { aramhexLatest } from "@/lib/aramhex-real";
import { AUGMENT_LEVELS, GAME_LENGTH, at, cardPool, drawCard, drawScreen, legendaryAt, levelAt, rng, screenTier, shuffle, wpick, type Rng } from "@/lib/practice-game";
import { feed } from "./feed";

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
//
// Headliners (thread "Test every headliner's effect on picks", 2026-11-28): half the games draw one from their own
// seeded source (so the other games play exactly as before) and play its augment rules: Command Line (screens Silver
// or Gold, the first reroll on a screen draws one tier higher), Maestro (4 cards a screen), K/DA (an extra screen
// between the regular ones for 93% of players, where the owner archive puts it: before round 1 2%, after round 1 8%,
// 2 18%, 3 29%, 4 43%), Superfans (a 5th screen after round 4 for 29%) and HEARTSTEEL (a member's sticker on a card a
// third of the time, valued by stickerValue with the augments held). The engine gets the headliner, the extra-screen
// fields and the sticker points, as the apps pass them.
//
// Thin data (Nico 2026-11-29: "focus on things we have least data on while staying realistic"):
// ENGINE_SELFPLAY_THIN = the share of games (0-1, default 0) that go where the public data is thinnest, by the latest
// AramHex patch's real game counts. Each such game is still a real game: the champion's own augment pool, the engine's
// tier odds and offer weights, the real level and buy clock, the headliners' own rules. Only which game gets played
// moves: the champion is drawn by 1/(its games) (about 30x more often for the least played than the most played) and
// both players keep it; a headliner comes in 80% of them instead of half; the random player takes the card with the
// fewest games on this champion 75% of the time (else a random one) and rerolls the card with the most; its detours
// (60% of buys instead of 40%) favour the champion's own listed items with the fewest games, by 1/sqrt(games + 50).
// Which games are thin comes from their own seeded source, so the other games play exactly as before.

const GAMES = Number(process.env.ENGINE_SELFPLAY_GAMES ?? 24);
const SEED = Number(process.env.ENGINE_SELFPLAY_SEED ?? 1);
const OUT = process.env.ENGINE_SELFPLAY_OUT;
const STEPS = process.env.ENGINE_SELFPLAY_STEPS;
/** The nightly run reports instead of failing: a strict failure there is read by the thread that runs it. */
const REPORT_ONLY = process.env.ENGINE_SELFPLAY_REPORT_ONLY === "1";
/** ENGINE_SELFPLAY_REVIEW=1: also save borderline calls no check fails on (close calls, rerolling an A-tier card, keeping
 *  a weak card, a sticker that flips the pick, a path that moves with nothing changed) as "review:" cases for Nico
 *  (they never fail the test). DeepScores here are each card's score on the champion (RankedAugment.deep), before the
 *  synergy and combo points the pick also counts. */
const REVIEW = process.env.ENGINE_SELFPLAY_REVIEW === "1";
/** ENGINE_SELFPLAY_ONLY=1174,2552: play only these games (of the GAMES with this SEED), to replay a saved case. */
const ONLY = new Set((process.env.ENGINE_SELFPLAY_ONLY ?? "").split(",").filter(Boolean).map(Number));
const THIN = Math.min(1, Math.max(0, Number(process.env.ENGINE_SELFPLAY_THIN ?? 0) || 0));
/** ENGINE_SELFPLAY_GOLDEN=<folder>: engine parity corpus for another engine build (the native C++ app, Nico 2026-11-29:
 *  "Make sure everything impacted by app change is properly adjusting"). Writes data.json (the engine's inputs: overlay
 *  champions, damage kinds, augment picks, team fit) and calls.jsonl, one line per engine call this run makes:
 *  {fn, args, out}. scripts/practice-sim/golden-replay.ts replays it on an engine build and diffs every output; a new
 *  engine replaces this one only once every call matches. */
const GOLDEN = process.env.ENGINE_SELFPLAY_GOLDEN;
/** ENGINE_SELFPLAY_SEQUENCES=<file>: the true screen sequence of every game, for testing the app's screen readers
 *  (Nico 2026-11-29: "For hardest/least predictable, try to find solutions and use practice simulator to test"): each
 *  augment screen (time, level, tier, headliner extra screen, cards, each reroll and the pick) and, from a separate
 *  random source so the games play as before, the enemies' augments by time (the truth a Tab-screen read must find).
 *  research/readers/sequences.py turns it into timed reader cases with faults. */
const SEQUENCES = process.env.ENGINE_SELFPLAY_SEQUENCES;
/** About 0.6 s a game on a laptop; GitHub runners are slower, so allow 3 s a game (at least 15 minutes). */
const TIMEOUT = Math.max(900_000, GAMES * 3_000);

/** Real game counts (latest AramHex patch): per champion, its games, and its games with each augment and item. */
type Counts = { champ: (alias: string) => number; aug: (alias: string, id: number) => number; item: (alias: string, id: number) => number };
type Data = { champs: OverlayChamp[]; k: Kinds; picks: Picks; fit: Fit & TeamFitData; counts: Counts };
type Case = Record<string, unknown> & { check: string; strict: boolean; champ: string; g: number };
// Engine options that only newer engines take (offerWeightsFor and rerollAdvice's champ, engine 1.4.26+ / PR #814).
const Ex = E as unknown as { offerWeightsFor?: (p: Picks, champ?: string) => (id: number) => number };

async function load(): Promise<Data> {
  const champs = ((await feed(overlayGET)) as { champions: OverlayChamp[] }).champions;
  const fit = (await feed(fitGET)) as Fit & TeamFitData;
  const items = aramhexLatest<Record<string, { all: [number, number]; items: Record<string, [number, number]> }>>("items") ?? {};
  const augs = aramhexLatest<Record<string, Record<string, [number, number]>>>("augments") ?? {};
  const num = (a: string) => String(fit.ids?.[a] ?? "");
  const counts: Counts = {
    champ: (a) => items[num(a)]?.all?.[0] ?? 0,
    aug: (a, id) => augs[num(a)]?.[String(id)]?.[0] ?? 0,
    item: (a, id) => items[num(a)]?.items?.[String(id)]?.[0] ?? 0,
  };
  return { champs, k: (await feed(kindsGET)) as Kinds, picks: (await feed(picksGET)) as Picks, fit, counts };
}

async function play(d: Data) {
  const { champs, k, picks, fit, counts } = d;
  const cases: Case[] = [];
  const soft = new Map<string, number>();
  const steps: { g: number; champ: string; taken: number[]; game: GameState }[] = [];
  const golden: string[] = [];
  type Screen = { t: number; level: number; tier: string; extra: boolean; cards: number[]; steps: ({ reroll: number; from: number; to: number } | { pick: number; id: number })[] };
  const sequences: { g: number; seed: number; player: string; champ: string; headliner: string | null; length: number; levels: number[]; screens: Screen[]; enemies: { champ: string; augments: { t: number; id: number }[] }[] }[] = [];
  const rec = (fn: string, args: Record<string, unknown>, out: unknown) => { if (GOLDEN) golden.push(JSON.stringify({ fn, args, out })); };
  const byId = new Map(champs.map((c) => [c.id, c]));
  const roster = champs.map((c) => c.id).filter((a) => fit.champions[a] && E.keyIn(picks.champions, a));
  const tierOf = (id: number) => picks.augments[id]?.[1] ?? "";
  const cost = (id: number) => k.recipes[String(E.ownedId(id))]?.[1] ?? 0;
  const legend = (id: number) => cost(id) >= 2000 && !k.boots.includes(E.ownedId(id));
  const ids = (l?: { icon: string | null }[]) => (l ?? []).map((x) => E.itemId(x.icon)).filter((i) => i > 0 && k.recipes[i]);
  let moments = 0, screens = 0, rerolls = 0;
  const thinTally = { games: 0, champGames: [] as number[], augGames: [] as number[], detourGames: [] as number[] };
  const byHl = new Map<string, { games: number; screens: number; extra: number; stickers: number }>();
  const tally = (h: string) => byHl.get(h) ?? (byHl.set(h, { games: 0, screens: 0, extra: 0, stickers: 0 }), byHl.get(h)!);

  for (let g = 1; g <= GAMES; g++) {
    // give the event loop a turn now and then, so vitest's worker can report progress on long runs (without it, a
    // 1,500-game run on a slow machine ends with "Timeout calling onTaskUpdate")
    if (g % 25 === 0) await new Promise((res) => setImmediate(res));
    if (ONLY.size && !ONLY.has(g)) continue;
    const r: Rng = rng(SEED * 100003 + g * 7919);
    const player = g % 2 ? "engine" : "random";
    const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
    const thin = THIN > 0 && rng(SEED * 7727 + g * 15485863)() < THIN;
    // champion select: ten champions and a bench; the engine player takes the option with the best Team score (a thin
    // game first draws a thin-data champion, the rest of the lobby as usual, and both players keep it)
    const thinPick = thin ? wpick(roster, (a) => 1 / Math.max(1, counts.champ(a)), r) : null;
    const deal = thinPick ? [thinPick, ...shuffle(roster.filter((a) => a !== thinPick), r)] : shuffle(roster, r);
    let mine = deal[0];
    const allies = deal.slice(1, 5), enemies = deal.slice(5, 10), bench = deal.slice(10, 14);
    const add = (check: string, strict: boolean, extra: Record<string, unknown>) => cases.push({ check, strict, champ: mine, g, player, seed: SEED, ...extra });
    const review = (kind: string, extra: Record<string, unknown>) => { if (REVIEW) add(`review: ${kind}`, false, extra); };
    const opts = rankPicks(fit, allies, [mine, ...bench]);
    rec("rankPicks", { allies, options: [mine, ...bench] }, opts);
    for (const p of opts) if (![p.score, p.strength, p.fit].every(Number.isFinite)) add("champ select score not a number", true, { select: { mine, allies, bench, enemies }, option: p });
    if (opts.length !== new Set([mine, ...bench]).size) add("champ select dropped an option", true, { select: { mine, allies, bench, enemies }, options: opts.map((p) => p.id) });
    if (player === "engine" && opts[0] && !thin) mine = opts[0].id;
    if (thin) { thinTally.games++; thinTally.champGames.push(counts.champ(mine)); }
    for (const team of [[...allies, mine], enemies]) { const e = teamEdge(fit, team); rec("teamEdge", { team }, e); if (!Number.isFinite(e) || Math.abs(e) > 0.6) add("team edge out of range", true, { team, edge: e }); }

    const champ = byId.get(mine)!, ck = E.keyIn(picks.champions, mine)!;
    const pool = picks.champions[ck].map((x) => x[0]);
    const weight = Ex.offerWeightsFor ? Ex.offerWeightsFor(picks, mine) : () => 1;
    const u = r(), uBuy = Math.min(0.95, Math.max(0.05, u + (r() - 0.5) * 0.2)), length = at(GAME_LENGTH, r());
    const enemyU = enemies.map(() => r());
    const detours = [...ids(champ.situational), ...ids(champ.rest), ...(champ.laterSlots ?? []).flatMap((s) => ids(s.items))].filter(legend);
    const taken: number[] = [], seen: number[] = [], tiers: string[] = [], items: number[] = [];
    let prev: { path: string; quiet: boolean; game: GameState } | null = null;
    // the headliner, from its own source so games without one play as before
    const hr = rng(SEED * 31337 + g * 104729);
    const headliner = hr() < (thin ? 0.8 : 0.5) ? HEADLINERS[Math.floor(hr() * HEADLINERS.length)] : undefined;
    const hl = headliner ? E.headlinerKey(headliner) : "";
    let kdaAfter = -1;
    if (hl === "kda" && hr() < 0.93) { let x = hr(); kdaAfter = KDA_AFTER.findIndex((p) => (x -= p) <= 0); if (kdaAfter < 0) kdaAfter = 4; }
    const superfansExtra = hl === "superfans" && hr() < 0.29;
    let extraTaken = 0, regular = 0;
    const screensSeq: Screen[] = [], levelsSeq: number[] = [];
    let cur: Screen | null = null;
    const members = Object.keys(E.STICKERS);
    const hlTally = tally(headliner ?? "none");
    hlTally.games++;

    for (let t = 0; t <= length; t += 60) {
      const level = levelAt(t, u);
      levelsSeq.push(level);
      let newAug = false;
      const enemyState = enemies.map((e, i) => ({ champ: e, items: ids(byId.get(e)?.items).filter(legend).slice(0, [0, 1, 2, 3, 4, 5].filter((n) => (legendaryAt(n, enemyU[i]) ?? Infinity) <= t).length), level }));
      const game = (offer?: number[]): GameState => ({ champ: mine, items: [...items], level, t, gold: Math.floor(r() * 2500), dead: r() < 0.3,
        ...(offer ? { offer } : {}), allies: allies.map((a) => ({ champ: a, level })), enemies: enemyState });

      // one augment screen (extra = K/DA's or Superfans' extra screen, not a regular round)
      const runScreen = (extra: boolean): boolean => {
        let tier = extra ? screenTier([], E.TIER_ODDS, r) : screenTier(tiers, E.TIER_ODDS, r);
        if (hl === "commandline" && tier === "prismatic") tier = "gold";
        const gone = () => new Set([...taken, ...seen]);
        const nCards = hl === "maestro" ? E.MAESTRO_CARDS : 3;
        const cards = drawScreen(cardPool(pool, tierOf, tier, gone(), (id) => E.locked(id, taken)), weight, r, nCards).map((id) => ({ id, rerolled: false }));
        if (cards.length < nCards) soft.set(`thin pool: fewer than ${nCards} ${tier} cards left`, (soft.get(`thin pool: fewer than ${nCards} ${tier} cards left`) ?? 0) + 1);
        if (!cards.length) return false;
        screens++; hlTally.screens++; if (extra) hlTally.extra++;
        if (SEQUENCES) { cur = { t, level, tier, extra, cards: cards.map((c) => c.id), steps: [] }; screensSeq.push(cur); }
        const xp = { extraTaken, extraScreen: extra };
        const stickerOf = new Map<number, string>();
        const stick = (id: number) => { if (hl === "heartsteel" && r() < 1 / 3) { stickerOf.set(id, pick(members)); hlTally.stickers++; } };
        cards.forEach((c) => stick(c.id));
        let ranked: RankedAugment[] = [];
        for (let step = 0; step < 2 * nCards; step++) {
          const stickers: Record<number, number> = {};
          for (const [id, m] of stickerOf) if (cards.some((c) => c.id === id)) {
            const v = E.stickerValue(m, champ, k, picks, level, [...taken, id]);
            if (v) stickers[id] = v.points;
            if (v && (!Number.isFinite(v.points) || v.points < 0 || v.points > 10)) add("sticker value out of range", true, { member: m, id, value: v });
          }
          const left = E.picksLeft(taken.length, headliner, xp);
          if (!Number.isFinite(left) || left < 0) add("picks left negative or not a number", true, { headliner, taken: [...taken], ...xp, left });
          ranked = E.rankAugments(picks, ck, taken, { seen: [...seen], tier, headliner, stickers, ...xp });
          rec("rankAugments", { champ: ck, taken: [...taken], opts: { seen: [...seen], tier, headliner, stickers, ...xp } }, ranked);
          const offerIds = cards.map((c) => c.id);
          const offered = ranked.filter((a) => offerIds.includes(a.id));
          const rerolled = cards.filter((c) => c.rerolled).map((c) => c.id);
          const ropts = { seen: [...seen], rerolled, champ: mine, headliner };
          const rr = offered.length >= 2 ? E.rerollAdvice(picks, ranked, offered, taken, ropts) : null;
          if (rr) rec("rerollAdvice", { ranked, offered, taken: [...taken], opts: ropts }, rr);
          const ctx = { input: { game: game(offerIds), taken: [...taken], lucky: false }, seen: [...seen], tiers: [...tiers], headliner: headliner ?? null, extra: xp, stickers,
            ...(stickerOf.size ? { members: Object.fromEntries([...stickerOf].filter(([id]) => offerIds.includes(id))) } : {}),
            screen: { tier, n: taken.length + 1, cards: cards.map((c) => ({ ...c })) },
            out: { offer: offered.map((a) => ({ id: a.id, score: a.score, deep: a.deep, conflict: a.conflict ?? null })), reroll: rr },
            data: { thin, champGames: counts.champ(mine), augGames: Object.fromEntries(offerIds.map((id) => [id, counts.aug(mine, id)])) } };
          // --- augment checks
          for (const a of ranked) if (taken.includes(a.id)) add("ranked an augment already taken", true, { ...ctx, id: a.id });
          if (offered.length < offerIds.length) add("offered card missing from the ranking", true, { ...ctx, missing: offerIds.filter((id) => !offered.some((a) => a.id === id)) });
          for (const a of offered) if (a.deep > 100 || !Number.isFinite(a.score)) add("DeepScore outside 0-100", true, { ...ctx, id: a.id });
          if (rr) {
            if (!offerIds.includes(rr.best)) add("reroll advice best card not on screen", true, ctx);
            if (rr.action === "reroll" && (rr.card === null || !offerIds.includes(rr.card))) add("reroll advice names a card not on screen", true, ctx);
            if (rr.action === "reroll" && rerolled.includes(rr.card!)) add("reroll advice rerolls a card twice", true, ctx);
            for (const [id, v] of Object.entries(rr.cards ?? {})) if (v === "reroll" && rerolled.includes(Number(id))) add("card verdict says reroll on a rerolled card", true, { ...ctx, id: Number(id) });
            const ok = offered.filter((a) => !a.conflict);
            const top = ok.length ? ok.reduce((x, y) => (y.score > x.score ? y : x)) : null;
            const bestA = offered.find((a) => a.id === rr.best);
            if (top && bestA && bestA.conflict) add("keeps a conflicting card", true, ctx);
            // tieBreakTake: Take may be a near-tied card the tie-break picked, never one outside the best card's noise band
            const tiedTop = !!rr.tie && rr.tie.id === rr.best && rr.tie.with.includes(top?.id ?? -1);
            if (top && bestA && !tiedTop && Math.round(bestA.score * 10) < Math.round(top.score * 10)) add("best card is not the highest score", true, { ...ctx, top: top.id });
            if (rr.tie && (rr.tie.id !== rr.best || rr.cards?.[rr.best] === undefined)) add("tie-break pick is not the Take card", true, ctx);
            if (!Number.isFinite(rr.gain) || rr.beats < 0 || rr.beats > 1) add("reroll numbers not finite", true, ctx);
            if (!!rr.hacked !== (hl === "commandline" && !rerolled.length)) add("hacked reroll called on the wrong screen", true, ctx);
            // hackedWeakest (Nico 2026-11-29): on a hacked screen only the weakest card you won't take says Reroll
            if (rr.hacked && rr.cards && E.RULES.hackedWeakest?.on) {
              const marked = Object.entries(rr.cards).filter(([, v]) => v === "reroll").map(([id]) => Number(id));
              const rest = offered.filter((a) => a.id !== rr.best);
              const low = rest.length ? Math.min(...rest.map((a) => (a.conflict ? -Infinity : a.score))) : null;
              if (marked.length > 1 || marked.some((id) => { const a = offered.find((x) => x.id === id); return !a || (a.conflict ? -Infinity : a.score) !== low; }))
                add("Command Line: more than the weakest card says Reroll", true, { ...ctx, marked });
            }
          }
          const ties = offered.length >= 2 ? E.nearTies(picks, ck, offered) : [];
          if (ties.some((id) => !offerIds.includes(id))) add("near tie not on screen", true, { ...ctx, ties });
          // --- borderline calls for review (first read of each screen only)
          if (REVIEW && step === 0 && rr && offered.length >= 2) {
            const ok = [...offered].filter((a) => !a.conflict).sort((a, b) => b.deep - a.deep);
            if (ok.length >= 2 && ok[0].deep - ok[1].deep <= 1 && !ties.length && rr.cards?.[ok[0].id] !== rr.cards?.[ok[1].id])
              review("close call, different verdicts, no near-tie shown", { ...ctx, ties, pair: [ok[0].id, ok[1].id] });
            if (hl === "commandline" && ok[0] && ok[0].deep >= 59 && !offerIds.some((id) => rr.cards?.[id] === "take")) review("Command Line: every card says Reroll, the top one A tier or better", { ...ctx, id: ok[0].id });
            const keep = offered.find((a) => a.id === rr.best);
            const higher = ok.filter((a) => a.id !== rr.best && rr.cards?.[a.id] === "reroll" && keep && Math.round(a.deep) - Math.round(keep.deep) >= 2);
            // a tie-break Take (Nico's order: held pair, potential, team, fewer players) over a near-tied higher card is its
            // own line, so it doesn't hide the rest (run 5: 5,473 of 5,473 were tie-breaks)
            const tb = rr.tie && rr.tie.id === keep?.id ? new Set(rr.tie.with) : new Set<number>();
            const byTie = higher.filter((a) => tb.has(a.id)), other = higher.filter((a) => !tb.has(a.id));
            if (keep && other.length) review("the card to keep has a lower DeepScore on this champion than one marked reroll", { ...ctx, id: keep.id, higher: other.map((a) => a.id) });
            if (keep && byTie.length) review(`tie-break Take on a lower DeepScore (${rr.tie!.why})`, { ...ctx, id: keep.id, higher: byTie.map((a) => a.id), gap: Math.max(...byTie.map((a) => Math.round(a.deep) - Math.round(keep.deep))) });
            if (Object.keys(stickers).length) {
              const plain = E.rankAugments(picks, ck, taken, { seen: [...seen], tier, headliner, ...xp }).filter((a) => offerIds.includes(a.id) && !a.conflict);
              const pb = plain.length ? plain.reduce((x, y) => (y.score > x.score ? y : x)) : null;
              const sb = ok.length ? ok.reduce((x, y) => (y.score > x.score ? y : x)) : null;
              const gap = pb && sb ? (plain.find((a) => a.id === pb.id)?.deep ?? 0) - (plain.find((a) => a.id === sb.id)?.deep ?? 0) : 0;
              if (pb && sb && pb.id !== sb.id && gap > 5) review("a HEARTSTEEL sticker flips the pick by more than 5 DeepScore", { ...ctx, without: pb.id, with: sb.id, gap });
            }
          }
          // --- the player's move: reroll a card, or take one
          const can = cards.map((c, j) => (c.rerolled ? -1 : j)).filter((j) => j >= 0);
          let j = -1;
          if (player === "engine") {
            const want = rr?.cards ? Object.entries(rr.cards).filter(([, v]) => v === "reroll").map(([id]) => Number(id)) : rr?.action === "reroll" && rr.card !== null ? [rr.card] : [];
            j = cards.findIndex((c) => want.includes(c.id) && !c.rerolled);
          } else if (can.length && r() < 0.4) j = thin ? can.reduce((x, y) => (counts.aug(mine, cards[y].id) > counts.aug(mine, cards[x].id) ? y : x)) : pick(can);
          if (j < 0) {
            const fewest = () => cards.reduce((x, y) => (counts.aug(mine, y.id) < counts.aug(mine, x.id) ? y : x)).id;
            const choice = player === "engine" ? (rr?.best ?? offered[0]?.id ?? cards[0].id) : thin && r() < 0.75 ? fewest() : pick(cards).id;
            if (thin && player === "random") thinTally.augGames.push(counts.aug(mine, choice));
            const ca = offered.find((a) => a.id === choice);
            if (player === "engine" && ca && ca.deep < 32 && cards.some((c) => !c.rerolled)) review("keeps a C-or-lower card with rerolls left", { ...ctx, id: choice });
            cur?.steps.push({ pick: cards.findIndex((c) => c.id === choice), id: choice });
            seen.push(...cards.map((c) => c.id));
            taken.push(choice);
            if (extra) extraTaken++; else tiers.push(tier);
            return true;
          }
          // Command Line: the first reroll on a screen draws one tier higher
          const drawTier = hl === "commandline" && !rerolled.length ? E.NEXT_TIER[tier] ?? tier : tier;
          const nid = drawCard(cardPool(pool, tierOf, drawTier, new Set([...gone(), ...cards.map((c) => c.id)]), (id) => E.locked(id, taken)), weight, r);
          if (nid === null) { soft.set("reroll with nothing left to draw", (soft.get("reroll with nothing left to draw") ?? 0) + 1); cards[j].rerolled = true; continue; }
          seen.push(cards[j].id);
          cur?.steps.push({ reroll: j, from: cards[j].id, to: nid });
          cards[j] = { id: nid, rerolled: true };
          stick(nid);
          rerolls++;
        }
        return false;
      };

      // augment screens due at this level, with K/DA's extra one after its round and Superfans' after the last
      if (kdaAfter === 0 && !extraTaken && runScreen(true)) newAug = true;
      while (regular < AUGMENT_LEVELS.length && level >= AUGMENT_LEVELS[regular]) {
        if (!runScreen(false)) break;
        regular++; newAug = true;
        if (kdaAfter === regular && !extraTaken && runScreen(true)) newAug = true;
      }
      if (superfansExtra && regular === AUGMENT_LEVELS.length && !extraTaken && t + 60 > length && runScreen(true)) newAug = true;

      // the item plan this minute
      const input = { champ, kinds: k, picks, fit, game: game(), taken: [...taken] };
      let out: Plan;
      try { out = E.plan(input); }
      catch (e) { add("plan() threw", true, { input: { game: input.game, taken: input.taken, lucky: false }, error: String(e) }); break; }
      moments++;
      steps.push({ g, champ: mine, taken: [...taken], game: input.game });
      rec("plan", { champ: mine, game: input.game, taken: [...taken] }, out);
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
      if (legOwned.length <= 6 && dropped.length > (out.rules.includes("sellMismatch") ? 1 : 0) + (out.rules.includes("fullBuildSwap") ? 1 : 0)) add("owned legendary missing from the path", true, { ...ctx, dropped });
      // soft: the path moved with nothing of yours changing (no buy, no augment)
      const key = path.join();
      if (prev && prev.quiet && !newAug && prev.path !== key) {
        // what moved it: the same plan with the enemies as they were a minute ago (their items, levels) gives the old
        // path back when it was the enemies; else the champion's own level, the clock or gold. A path answering the enemies
        // is the engine working (counter items), so only the rest is a call to review.
        const samePath = (g2: typeof input.game) => E.plan({ ...input, game: g2 }).path.map((x) => E.ownedId(E.itemId(x.icon))).join() === prev!.path;
        const cause = samePath({ ...input.game, enemies: prev.game.enemies }) ? "enemies"
          : samePath({ ...input.game, level: prev.game.level, t: prev.game.t, gold: prev.game.gold, dead: prev.game.dead }) ? "own level, clock or gold" : "other";
        const label = `path changed with no buy or augment (${cause})`;
        soft.set(label, (soft.get(label) ?? 0) + 1);
        if (cause !== "enemies") review(label, { ...ctx, before: prev.path.split(",").map(Number), cause });
      }

      // buys at the real legendary times: the engine player buys Next, the random one a detour 40% of the time
      let bought = false;
      const legs = items.filter(legend).length;
      const due = legendaryAt(legs, uBuy);
      if (due !== null && t >= due && items.length < 6) {
        const rules = E.itemRules(k);
        const free = (i: number) => !items.some((o) => E.ownedId(o) === E.ownedId(i) || rules.clash(o, i));
        const nx = out.next.map((x) => E.itemId(x.icon)).find((i) => legend(i) && free(i)) ?? out.path.map((x) => E.itemId(x.icon)).find((i) => legend(i) && free(i));
        const det = detours.filter(free);
        const buy = player === "random" && det.length && r() < (thin ? 0.6 : 0.4)
          ? (thin ? wpick(det, (i) => 1 / Math.sqrt(counts.item(mine, E.ownedId(i)) + 50), r) : pick(det)) : nx;
        if (thin && buy !== undefined && buy !== nx) thinTally.detourGames.push(counts.item(mine, E.ownedId(buy)));
        if (buy !== undefined) { items.push(buy); bought = true; }
      }
      const boots = out.path.map((x) => E.itemId(x.icon)).find((i) => k.boots.includes(E.ownedId(i)));
      if (boots && items.some(legend) && !items.some((i) => k.boots.includes(E.ownedId(i))) && items.length < 6) { items.push(boots); bought = true; }
      prev = { path: key, quiet: !bought, game: input.game };
    }
    if (SEQUENCES) {
      // enemies' augments, from their own source: each takes a card of its own pool at the regular rounds by its level
      const er = rng(SEED * 52711 + g * 6007);
      const enemiesSeq = enemies.map((e, i) => {
        const ek = E.keyIn(picks.champions, e);
        const epool = ek ? picks.champions[ek].map((x) => x[0]) : [];
        const got: { t: number; id: number }[] = [], tiersE: string[] = [];
        for (const lv of AUGMENT_LEVELS) {
          let tt = 0;
          while (tt <= length && levelAt(tt, enemyU[i]) < lv) tt += 60;
          if (tt > length) break;
          const tier = screenTier(tiersE, E.TIER_ODDS, er);
          const card = drawCard(cardPool(epool, tierOf, tier, new Set(got.map((x) => x.id)), (id) => E.locked(id, got.map((x) => x.id))), () => 1, er);
          if (card === null) break;
          tiersE.push(tier); got.push({ t: tt, id: card });
        }
        return { champ: e, augments: got };
      });
      sequences.push({ g, seed: SEED, player, champ: mine, headliner: headliner ?? null, length, levels: levelsSeq, screens: screensSeq, enemies: enemiesSeq });
    }
  }
  return { cases, soft, steps, moments, screens, rerolls, byHl, thinTally, golden, data: d, sequences };
}

const HEADLINERS = ["Command Line", "Maestro", "K/DA", "Superfans", "HEARTSTEEL"];
/** Where K/DA's extra screen comes, by regular rounds already taken (owner archive, 225 players, extraRound). */
const KDA_AFTER = [0.02, 0.08, 0.18, 0.29, 0.43];

let cache: ReturnType<typeof play> | null = null;
const games = () => (cache ??= load().then(play));

describe("self-play practice games (logic only)", () => {
  it("plays games end to end", async () => {
    const { moments, screens } = await games();
    expect(moments).toBeGreaterThan((ONLY.size || GAMES) * 5);
    expect(screens).toBeGreaterThan((ONLY.size || GAMES) * 2);
  }, TIMEOUT);

  it("plays the headliners' augment rules", async () => {
    const { byHl } = await games();
    if (ONLY.size) return;
    expect(byHl.get("none")?.games).toBeGreaterThan(0);
    expect([...byHl.keys()].filter((h) => h !== "none").length).toBeGreaterThanOrEqual(3);
  }, TIMEOUT);

  it("thin-data games play the thinner champions (ENGINE_SELFPLAY_THIN)", async () => {
    const { thinTally } = await games();
    if (!THIN) return expect(thinTally.games).toBe(0);
    const d = await load();
    const all = d.champs.map((c) => d.counts.champ(c.id)).filter((n) => n > 0).sort((x, y) => x - y);
    const played = [...thinTally.champGames].sort((x, y) => x - y);
    expect(played[Math.floor(played.length / 2)]).toBeLessThan(all[Math.floor(all.length / 2)]);
  }, TIMEOUT);

  it("never breaks a strict check; writes the cases and report", async () => {
    const { cases, soft, steps, moments, screens, rerolls, byHl, thinTally } = await games();
    const med = (l: number[]) => (l.length ? [...l].sort((x, y) => x - y)[Math.floor(l.length / 2)] : 0);
    const allChamp = ((d) => d.champs.map((c) => d.counts.champ(c.id)).filter((n) => n > 0))(await load());
    const under = (l: number[], n: number) => (l.length ? `${Math.round((100 * l.filter((x) => x < n).length) / l.length)}%` : "-");
    const strict = cases.filter((c) => c.strict);
    const byCheck = new Map<string, Case[]>();
    for (const c of cases) byCheck.set(c.check, [...(byCheck.get(c.check) ?? []), c]);
    const lines = [
      `# Practice game self-play: ${GAMES} games, seed ${SEED}, engine ${E.ENGINE_VERSION}${THIN ? `, ${Math.round(THIN * 100)}% thin-data focus` : ""}`,
      "",
      `${moments} item moments, ${screens} augment screens, ${rerolls} rerolls. ${strict.length} strict failures.`,
      "",
      "| Check | Cases | Champions | Strict |",
      "|---|---|---|---|",
      ...[...byCheck].sort((a, b) => b[1].length - a[1].length).map(([kind, l]) => `| ${kind} | ${l.length} | ${new Set(l.map((c) => c.champ)).size} | ${l[0].strict ? "yes" : "no"} |`),
      ...[...soft].map(([kind, n]) => `| ${kind} | ${n} | | no |`),
      "",
      "| Headliner | Games | Screens | Extra screens | Stickers |",
      "|---|---|---|---|---|",
      ...[...byHl].map(([h, v]) => `| ${h} | ${v.games} | ${v.screens} | ${v.extra} | ${v.stickers} |`),
      ...(thinTally.games ? ["", `Thin-data games: ${thinTally.games} of ${GAMES} (latest AramHex patch's game counts).`, "",
        "| In thin games | Median games | Under 1,000 games |", "|---|---|---|",
        `| Champion played (all champions' median ${med(allChamp)}) | ${med(thinTally.champGames)} | ${under(thinTally.champGames, 1000)} |`,
        `| Augment the random player took, on that champion | ${med(thinTally.augGames)} | ${under(thinTally.augGames, 1000)} |`,
        `| Detour item bought, on that champion | ${med(thinTally.detourGames)} | ${under(thinTally.detourGames, 1000)} |`] : []),
    ];
    if (OUT) {
      mkdirSync(join(OUT, "cases"), { recursive: true });
      writeFileSync(join(OUT, "summary.md"), lines.join("\n") + "\n");
      // up to 20 cases per check, each a practice-page flag (kind = the check), so replay-flag.ts reads them
      for (const [kind, l] of byCheck) l.slice(0, 20).forEach((c, i) =>
        writeFileSync(join(OUT, "cases", `${kind.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${i + 1}.json`), JSON.stringify({ v: 1, at: Date.now(), engine: E.ENGINE_VERSION, kind: c.check, note: `self-play g${c.g} seed ${SEED} (${c.player})`, ...c })));
    }
    if (STEPS) writeFileSync(STEPS, JSON.stringify(steps));
    if (SEQUENCES) writeFileSync(SEQUENCES, JSON.stringify({ engine: E.ENGINE_VERSION, seed: SEED, games: (await games()).sequences }));
    if (GOLDEN) {
      mkdirSync(GOLDEN, { recursive: true });
      const { golden, data: d } = await games();
      writeFileSync(join(GOLDEN, "data.json"), JSON.stringify({ engine: E.ENGINE_VERSION, seed: SEED, games: GAMES, champs: d.champs, kinds: d.k, picks: d.picks, fit: d.fit }));
      writeFileSync(join(GOLDEN, "calls.jsonl"), golden.join("\n") + "\n");
    }
    console.log(lines.join("\n"));
    if (!REPORT_ONLY) expect(strict.slice(0, 10).map((c) => `${c.check}: ${c.champ} g${c.g}`)).toEqual([]);
  }, TIMEOUT);
});
