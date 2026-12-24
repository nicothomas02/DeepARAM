// Golden harness for the C++ build engine: plays seeded games for every champion through the shipped TypeScript engine
// (apps/desktop/ui/engine.js, the bundle the site and apps run) and records each call and its JSON answer.
// engine_cli replays calls.jsonl and must print outs.jsonl byte for byte (tests/golden_test.cpp, CI parity job).
//
//   node apps/native/engine/tools/golden.mjs --feeds <dir> --out <dir> [--games 2] [--seed 1] [--steps archive.json]
//     [--engine <engine.js>] [--wasm <deeparam_engine.wasm>]   (--wasm: the served engine's C++ swap, awaited;
//                             e.g. --engine web/public/engine/build-engine.js --wasm web/public/engine/cpp/deeparam_engine.wasm)
//     [--calls more.jsonl]   (extra {"fn", "args"} lines with the same placeholders, e.g. the archive's offers as
//                             rankAugments / rerollAdvice calls; any function in FNS below)
//
// <dir> holds the six site feeds (web/scripts/dump-feeds.ts). A call is {"fn": name, "args": [positional args]};
// {"$feed": "damage-types"} stands for a loaded feed and {"$champ": "Ahri"} for that champion's overlay.json entry, so
// a line stays small and the native side passes the very objects the app would.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../../..");
const { buildSync } = createRequire(join(repo, "web/package.json"))("esbuild");
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const FEEDS = opt("feeds");
const OUT = opt("out");
const GAMES = Number(opt("games", 2));
const SEED = Number(opt("seed", 1));
const STEPS = opt("steps");
const CALLS = opt("calls");
const ENGINE = opt("engine", join(repo, "apps/desktop/ui/engine.js"));
const WASM = opt("wasm");
if (!FEEDS || !OUT) throw new Error("usage: golden.mjs --feeds <dir> --out <dir>");

export const FEED_NAMES = ["overlay", "damage-types", "augment-picks", "team-fit", "mechanism-profiles", "why-best"];
const feeds = Object.fromEntries(FEED_NAMES.map((n) => [n, JSON.parse(readFileSync(join(FEEDS, `${n}.json`), "utf8"))]));

// The engine as the apps load it, plus the champion-select scoring (lib/team-fit-score.ts) the native engine also serves.
// Web globals a WebAssembly stand-in (tools/wasm_shim.mjs) needs; the TS bundle uses none.
const ctx = vm.createContext({ TextEncoder, TextDecoder, atob, console, ...(WASM ? { DEEPENGINE_WASM_BINARY: new Uint8Array(readFileSync(WASM)) } : {}) });
vm.runInContext(readFileSync(ENGINE, "utf8"), ctx);
if (ctx.DeepEngineReady) {
  const impl = await ctx.DeepEngineReady;
  console.log(`golden: served engine runs ${impl} (C++ ${ctx.DeepEngine.NATIVE_ENGINE ?? "not loaded"})`);
  if (WASM && impl !== "cpp") throw new Error("--wasm given but the C++ engine did not load");
}
const tf = buildSync({ entryPoints: [join(repo, "web/src/lib/team-fit-score.ts")], bundle: true, format: "iife", globalName: "TeamFit", write: false, target: "es2020" });
vm.runInContext(tf.outputFiles[0].text, ctx);
const E = ctx.DeepEngine, TF = ctx.TeamFit;
const FNS = {
  plan: E.plan, rankAugments: E.rankAugments, rerollAdvice: E.rerollAdvice, tieBreak: E.tieBreak, nearTies: E.nearTies,
  enemyMagic: E.enemyMagic, startFor: E.startFor, rerolledBetween: E.rerolledBetween, stickerValue: E.stickerValue,
  whyBest: E.whyBest, skillUp: E.skillUp, situational: E.situational, mustHave: (c) => [...E.mustHave(c)],
  rankPicks: TF.rankPicks, teamEdge: TF.teamEdge, pairBoost: TF.pairBoost,
};

const champs = feeds.overlay.champions;
const byId = new Map(champs.map((c) => [c.id.toLowerCase(), c]));
const resolve = (v) => {
  if (Array.isArray(v)) return v.map(resolve);
  if (v && typeof v === "object") {
    if (v.$undefined === true) return undefined;
    if (typeof v.$feed === "string") return feeds[v.$feed] ?? null;
    if (typeof v.$champ === "string") return byId.get(v.$champ.toLowerCase());
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x)]));
  }
  return v;
};

mkdirSync(OUT, { recursive: true });
const calls = [], outs = [];
const call = (fn, args) => {
  // an undefined argument is written {"$undefined": true}, so both engines get undefined, as the apps pass it
  const line = JSON.stringify({ fn, args: args.map((a) => (a === undefined ? { $undefined: true } : a)) });
  const out = JSON.stringify(FNS[fn](...resolve(JSON.parse(line).args))) ?? "null";
  calls.push(line);
  outs.push(out);
  return JSON.parse(out);
};

// mulberry32
let s0 = SEED >>> 0;
const rnd = () => { s0 = (s0 + 0x6d2b79f5) >>> 0; let t = s0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
const sample = (xs, n) => { const a = [...xs], out = []; while (a.length && out.length < n) out.push(a.splice(Math.floor(rnd() * a.length), 1)[0]); return out; };

const K = { $feed: "damage-types" }, P = { $feed: "augment-picks" }, F = { $feed: "team-fit" }, W = { $feed: "why-best" }, M = { $feed: "mechanism-profiles" };
const kinds = feeds["damage-types"], picks = feeds["augment-picks"], fit = feeds["team-fit"];
const fitIds = Object.keys(fit.champions);
const finished = Object.entries(kinds.recipes).filter(([, r]) => r[1] >= 2000).map(([id]) => Number(id));
// augments enemies can hold that change their fight stats (enemyFightStats), for the app's Tab-scoreboard reads
const FIGHT_AUGS = Object.keys(JSON.parse(readFileSync(join(here, "../../../../web/src/data/enemy-fight-stats.json"), "utf8")).augments).map(Number);
const parts = Object.entries(kinds.recipes).filter(([, r]) => r[1] > 0 && r[1] < 1500).map(([id]) => Number(id));
const HEADLINERS = [undefined, undefined, undefined, "K/DA", "Command Line", "Maestro", "Debonair", "HEARTSTEEL", "La Ilusion", "Cafe Cuties", "Superfans", "Pentakill", "True Damage"];
const TIERS = ["silver", "gold", "prismatic"];
const tierOf = (id) => picks.augments[id]?.[1] ?? "";
const keyIn = (obj, c) => Object.keys(obj).find((k) => k.toLowerCase() === c.toLowerCase());

function playGame(champ) {
  const ck = keyIn(picks.champions, champ.id);
  const headliner = pick(HEADLINERS);
  const enemies = sample(fitIds.filter((x) => x.toLowerCase() !== champ.id.toLowerCase()), 5).map((c) => ({ champ: c, items: [], level: 1 }));
  const allies = sample(fitIds.filter((x) => x.toLowerCase() !== champ.id.toLowerCase()), 4);
  const taken = [], seen = [];
  let items = [], level = 3, t = 60, gold = 1400;
  const lucky = rnd() < 0.2;
  const game = () => {
    const g = { t, champ: champ.id, level, dead: rnd() < 0.3, gold, items: [...items], enemies: enemies.map((e) => ({ ...e, items: [...e.items], level: e.level, ...(e.augments ? { augments: [...e.augments] } : {}) })),
      allies: allies.map((a) => ({ champ: a, level })), skills: [1, 1, 1, 0].map((x, i) => Math.min(i === 3 ? 3 : 5, Math.floor(level / (i === 3 ? 6 : 3)))) };
    if (headliner) g.headliner = headliner;
    if (rnd() < 0.3) g.stats = [Math.round(rnd() * 120) / 100, 1 + Math.round(rnd() * 300) / 100, Math.round(rnd() * 120)];
    // lethality and flat magic pen (augmentPen), from the draws above so the random stream stays as it was
    if (g.stats) g.stats.push(Math.round(g.stats[2] * 1.5), Math.round(g.stats[1] * 20));
    if (rnd() < 0.1) g.anvilCrit = Math.round(rnd() * 40) / 100;
    if (rnd() < 0.2) g.offer = sample((picks.champions[ck] ?? []).map((r) => r[0]), 3);
    return g;
  };
  const planNow = () => call("plan", [{ champ: { $champ: champ.id }, kinds: K, picks: P, fit: F, game: game(), taken: [...taken], ...(lucky ? { lucky: true } : {}), why: W, profiles: M }]);
  // start of game
  call("startFor", [{ $champ: champ.id }, [], rnd() < 0.3 ? 1400 + Math.floor(rnd() * 900) : undefined, K]);
  let p = planNow();
  if (!ck) return;
  for (let screen = 0; screen < 4; screen++) {
    const tier = pick(TIERS);
    const opts = { seen: [...seen], tier, headliner, items: [...items], ...(lucky ? { lucky: true } : {}) };
    // styleAugShift: the plan's style when it isn't the default, else now and then one of the champion's other styles
    const others = (picks.builds?.[ck] ?? []).slice(1).map((b) => b[0]);
    const style = p?.switched?.style ?? p?.luckyStyle ?? (others.length && rnd() < 0.3 ? pick(others) : null);
    if (style) opts.style = style;
    if (headliner === "K/DA" && screen >= 2) { opts.extraTaken = rnd() < 0.5 ? 1 : 0; opts.extraScreen = rnd() < 0.3; }
    if (headliner === "HEARTSTEEL" && rnd() < 0.6) opts.stickers = Object.fromEntries(sample((picks.champions[ck] ?? []).map((r) => r[0]), 2).map((id) => [id, Math.round(rnd() * 200) / 100]));
    if (headliner === "Pentakill" && rnd() < 0.5) opts.empower = p?.empower ?? pick(["Q", "W", "E"]);
    const ranked = call("rankAugments", [P, ck, [...taken], opts]);
    const pool = ranked.filter((a) => tierOf(a.id) === tier && !seen.includes(a.id));
    if (pool.length < 3) break;
    let offered = sample(pool, headliner === "Maestro" ? 4 : 3).map((a) => ({ id: a.id, score: rnd() < 0.8 ? a.score : null, ...(headliner === "Debonair" && rnd() < 0.5 ? { gold: pick([0, 100, 200, 300]) } : {}) }));
    const rerolled = [];
    for (let r = 0; r < 3; r++) {
      const aopts = { seen: [...seen], rerolled: [...rerolled], headliner, items: [...items], champ: champ.id, ...(rnd() < 0.5 ? { team: { allies, fit: F } } : {}) };
      if (headliner === "K/DA") { aopts.extraTaken = opts.extraTaken; aopts.extraScreen = opts.extraScreen; }
      const adv = call("rerollAdvice", [P, ranked, offered, [...taken], aopts]);
      if (!adv || adv.action !== "reroll") break;
      const before = offered.map((o) => o.id);
      const fresh = pool.filter((a) => !before.includes(a.id) && !rerolled.includes(a.id) && !seen.includes(a.id));
      if (!fresh.length) break;
      const nu = pick(fresh);
      rerolled.push(adv.card, nu.id);
      offered = offered.map((o) => (o.id === adv.card ? { id: nu.id, score: nu.score } : o));
      call("rerolledBetween", [before, offered.map((o) => o.id)]);
    }
    const scored = offered.map((o) => ranked.find((a) => a.id === o.id)).filter(Boolean);
    const ties = call("nearTies", [P, ck, scored.map((a) => ({ id: a.id, score: a.score, ...(a.conflict ? { conflict: a.conflict } : {}) }))]);
    if (ties.length) call("tieBreak", [P, ck, [scored[0].id, ...ties], ranked, ...(rnd() < 0.5 ? [{ allies, fit: F }] : [])]);
    seen.push(...offered.map((o) => o.id));
    const chosen = rnd() < 0.75 ? scored.sort((a, b) => b.score - a.score)[0] : pick(scored);
    if (chosen) taken.push(chosen.id);
    if (headliner === "HEARTSTEEL" && rnd() < 0.5) call("stickerValue", [pick(["Aphelios", "Ezreal", "Kayn", "K'Sante", "Sett", "Yone", "Nobody"]), { $champ: champ.id }, K, P, level, [...taken]]);
    // time passes: buy along the path (sometimes off it), enemies build, level up
    for (let step = 0; step < 2; step++) {
      t += 120 + Math.floor(rnd() * 200);
      level = Math.min(18, level + 2 + Math.floor(rnd() * 2));
      gold = Math.floor(rnd() * 3500);
      for (const e of enemies) { e.level = Math.max(1, level + Math.floor(rnd() * 3) - 1); if (e.items.length < 6 && rnd() < 0.6) e.items.push(pick(finished)); }
      for (const e of enemies) if (rnd() < 0.15) (e.augments ??= []).push(pick(FIGHT_AUGS));
      const ids = (p?.path ?? []).map((it) => E.itemId(it.icon)).filter((id) => !items.includes(id));
      const r = rnd();
      if (r < 0.65 && ids.length && items.length < 6) items.push(ids[0]);
      else if (r < 0.75 && items.length < 6) items.push(pick(finished));
      else if (r < 0.85 && items.length < 6) items.push(pick(parts));
      else if (r < 0.9 && items.length > 1) items.splice(Math.floor(rnd() * items.length), 1);
      if (rnd() < 0.1 && items.length) items[Math.floor(rnd() * items.length)] += 220000;
      p = planNow();
      if (rnd() < 0.3) call("enemyMagic", [K, enemies.map((e) => ({ champ: e.champ, items: e.items }))]);
    }
  }
  if (rnd() < 0.5) call("skillUp", [champ.skills, [1, 1, 1, 0], level, [...taken], champ.id]);
  if (rnd() < 0.3) call("mustHave", [champ.id]);
}

for (let g = 0; g < GAMES; g++) for (const c of champs) playGame(c);
// Champion select scoring (team-fit-score.ts) on random teams.
for (let i = 0; i < 300; i++) {
  const team = sample(fitIds, 1 + Math.floor(rnd() * 4));
  call("rankPicks", [F, team, rnd() < 0.5 ? [] : sample(fitIds, 8)]);
  const five = sample(fitIds, 5);
  call("teamEdge", [F, five]);
}
// The site's build-time helpers: whyBest over each champion's build items (why-best.ts passes no augments or typeShare;
// the apps' plan passes both) and pairBoost on random pairs (team-fit.ts), fit pairs and unknown champions included.
const augIds = Object.keys(picks.augments).map(Number);
for (const c of champs) {
  const ids = [...new Set([...(c.items ?? []), ...(c.rest ?? []), ...(c.full ?? [])].map((x) => Number(x?.id ?? x)).concat(sample(finished, 4)).filter(Number.isFinite))];
  for (const id of ids) {
    call("whyBest", [id, c.id, c.name ?? c.id, [], W, M]);
    if (rnd() < 0.3) call("whyBest", [id, c.id, c.name ?? c.id, sample(augIds, 3), W, M, ...(rnd() < 0.5 ? [c.typeShare ?? { ap: 0.5, ad: 0.5 }] : [])]);
  }
}
call("whyBest", [3031, "Nobody", "Nobody", [], W]);
call("whyBest", [3031, "Ahri", "Ahri", [], null]);
const pairKeys = Object.keys(fit.pairs ?? {});
for (let i = 0; i < 400; i++) {
  const [a, b] = sample(fitIds, 2);
  call("pairBoost", [F, a, b]);
  if (pairKeys.length && rnd() < 0.3) { const k = pick(pairKeys).split(" "); if (k.length === 2) call("pairBoost", [F, k[1], k[0]]); }
}
call("pairBoost", [F, "Nobody", fitIds[0]]);

// Real archived game states (private, never committed): ENGINE_ARCHIVE_STEPS-style list.
if (STEPS) {
  for (const s of JSON.parse(readFileSync(STEPS, "utf8"))) {
    const c = byId.get(String(s.champ).toLowerCase());
    if (!c) continue;
    call("plan", [{ champ: { $champ: c.id }, kinds: K, picks: P, fit: F, game: { ...s.game, champ: c.id }, taken: s.taken, why: W, profiles: M }]);
  }
}

// Extra calls as given (private archive offers etc., never committed): one {"fn", "args"} per line.
let extra = 0;
if (CALLS) {
  for (const line of readFileSync(CALLS, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const { fn, args } = JSON.parse(line);
    if (!FNS[fn]) throw new Error(`--calls: unknown function ${fn}`);
    call(fn, args);
    extra++;
  }
}

// The apps' own parity cases (apps/native/tests/parity.mjs): 6 champions, plan early and mid game, rankAugments, enemyMagic.
const appEnemies = [{ champ: "Ahri", items: [] }, { champ: "Garen", items: [3068] }, { champ: "Lux", items: [] }, { champ: "Jinx", items: [3031] }, { champ: "Leona", items: [] }];
for (const name of ["Caitlyn", "Ahri", "Garen", "Nami", "Kaisa", "Sion"]) {
  const c = champs.find((x) => x.id.toLowerCase() === name.toLowerCase());
  if (!c) continue;
  for (const [t, items, level] of [[60, [], 3], [600, [3006, 3031], 11]])
    call("plan", [{ champ: { $champ: c.id }, kinds: K, picks: P, fit: F, game: { t, champ: name, level, dead: false, gold: 1200, items, enemies: appEnemies }, taken: [], why: W, profiles: M }]);
  const ck = Object.keys(feeds["augment-picks"].champions).find((k) => k.toLowerCase() === name.toLowerCase());
  if (ck) call("rankAugments", [P, ck, [], { seen: [], items: [] }]);
}
call("enemyMagic", [K, appEnemies.slice(0, 3)]);

// Allies with finished items (allyBuffUsers): every champion whose lists hold Ardent Censer or Staff of Flowing Water,
// on a team of casters and tanks, with one attacker on it, and with one ally who has no legendary yet.
const casters = [{ champ: "Ahri", items: [3089, 3157] }, { champ: "Lux", items: [6655] }, { champ: "Leona", items: [3068] }, { champ: "Darius", items: [3053] }].map((a) => ({ ...a, level: 13 }));
const teams = [casters, [...casters.slice(0, 3), { champ: "Jinx", items: [3031, 3094], level: 13 }], [...casters.slice(0, 3), { champ: "Darius", items: [], level: 13 }]];
for (const c of champs) {
  if (!/"id":(3504|6616)\b/.test(JSON.stringify(c))) continue;
  const base = { t: 700, champ: c.id, level: 13, dead: true, gold: 2600, enemies: appEnemies };
  const args = (items, allies) => [{ champ: { $champ: c.id }, kinds: K, picks: P, fit: F, game: { ...base, items, allies }, taken: [], why: W, profiles: M }];
  const first = call("plan", args([], casters)).path.map((it) => E.ownedId(E.itemId(it.icon))).find((id) => kinds.recipes[id]?.[1] >= 2000 && id !== 3504 && id !== 6616);
  if (first) for (const allies of teams) call("plan", args([first], allies));
}

writeFileSync(join(OUT, "calls.jsonl"), calls.join("\n") + "\n");
writeFileSync(join(OUT, "outs.jsonl"), outs.join("\n") + "\n");
writeFileSync(join(OUT, "meta.json"), JSON.stringify({ engine: E.ENGINE_VERSION, calls: calls.length, games: GAMES, seed: SEED, steps: !!STEPS, extra }, null, 1) + "\n");
console.log(`golden: ${calls.length} calls, engine ${E.ENGINE_VERSION} -> ${OUT}`);
