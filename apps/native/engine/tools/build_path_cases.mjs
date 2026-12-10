// Parity cases for build_path.cpp (build-engine.ts "Enemy team" up to plan()): most of these functions are reached only
// through plan(), so this records them directly, for every champion with varied game states, from the TypeScript
// source itself (bundled here with the helpers the shipped bundle doesn't export: placeAfter, ord, shiftSure, ...).
// tests/build_path_check.cpp replays the cases through the C++ port and must print every answer byte for byte.
//
//   node apps/native/engine/tools/build_path_cases.mjs --feeds <dir> --out <dir> [--states 4] [--seed 7] [--flip rule,rule]
//   build_path_check --data <feeds dir> --cases <out dir>
//
// A case is {"fn": wrapper, "args": [...]}: JSON-only arguments ({"$feed": name}, {"$champ": id} as in golden.mjs);
// Sets, item rules and callbacks are built by the wrapper on each side from plain ids (see W below).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../../..");
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const FEEDS = opt("feeds"), OUT = opt("out"), STATES = Number(opt("states", 4)), SEED = Number(opt("seed", 7));
if (!FEEDS || !OUT) throw new Error("usage: build_path_cases.mjs --feeds <dir> --out <dir>");
const req = createRequire(opt("esbuild-from", join(repo, "web/package.json")));
const { buildSync } = req("esbuild");

const engineDir = join(repo, "web/src/lib/engine");
const src = readFileSync(join(engineDir, "build-engine.ts"), "utf8") +
  "\nexport { placeAfter as __placeAfter, ord as __ord, shiftSure as __shiftSure, UPGRADE_TIMING as __UPGRADE_TIMING, BUY_SLOT as __BUY_SLOT };\n";
const bundle = buildSync({ stdin: { contents: src, resolveDir: engineDir, loader: "ts", sourcefile: "build-engine.ts" }, bundle: true, format: "iife", globalName: "DeepEngine", write: false, target: "es2020" });
const ctx = vm.createContext({});
vm.runInContext(bundle.outputFiles[0].text, ctx);
const E = ctx.DeepEngine;
// --flip a,b: those rules switched (on <-> off) to reach branches today's rules skip; the C++ side then needs a build
// whose data/rules.json has the same rules flipped. (Tables built at module load keep the rules they were built with.)
for (const r of (opt("flip", "") || "").split(",").filter(Boolean)) E.RULES[r].on = !E.RULES[r].on;

const FEED_NAMES = ["overlay", "damage-types", "augment-picks", "team-fit", "mechanism-profiles", "why-best"];
const feeds = Object.fromEntries(FEED_NAMES.map((n) => [n, JSON.parse(readFileSync(join(FEEDS, `${n}.json`), "utf8"))]));
const champs = feeds.overlay.champions;
const byId = new Map(champs.map((c) => [c.id.toLowerCase(), c]));
const resolve = (v) => {
  if (Array.isArray(v)) return v.map(resolve);
  if (v && typeof v === "object") {
    if (typeof v.$feed === "string") return feeds[v.$feed] ?? null;
    if (typeof v.$champ === "string") return byId.get(v.$champ.toLowerCase());
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x)]));
  }
  return v;
};
const kinds = feeds["damage-types"], picks = feeds["augment-picks"];
const augName = (id) => picks.augments[id]?.[0] ?? `#${id}`;
const rulesOf = (taken) => E.itemRules(kinds, taken);
const owned = (x) => (x?.plain ? new Set(x.plain) : new E.OwnedItems(x ?? []));
const listOrUndef = (x) => (x === null ? undefined : x);

// The wrappers: the C++ side (tests/build_path_check.cpp) has the same ones.
const W = {
  triggers: (k, fit, enemies, allies) => E.triggers(k, fit, enemies, allies),
  situational: (front, champ, k, fit, enemies, taken, skip, named) => { E.shiftTableFor(front); return E.situational(champ, k, fit, enemies, taken, owned(skip), named ? augName : undefined); },
  deadKinds: (taken) => [...E.deadKinds(taken)],
  pairFits: (p, ts) => E.pairFits(p, listOrUndef(ts)),
  pairOfKind: (p, ts) => E.pairOfKind(p, listOrUndef(ts)),
  augmentItemWhy: (p) => E.augmentItemWhy(p),
  slotCue: (game, taken, path, destiny, k) => E.slotCue(game, taken, path, destiny, k, augName),
  masterworkOrder: (game, k) => E.masterworkOrder(game, k),
  shiftOf: (front, taken, id) => { E.shiftTableFor(front); return E.shiftOf(taken, id); },
  shiftSure: (v, at) => E.__shiftSure(listOrUndef(v), at),
  classBuild: (p, k, style, magic, taken) => E.classBuild(p, k, style, magic, rulesOf(taken)),
  ownBuild: (bought, p, k, taken, want) => E.ownBuild(listOrUndef(bought), p, k, rulesOf(taken), want),
  pickBuild: (base0, p, k, champ, taken, own, rtaken, forced, baseStyle, bought) => E.pickBuild(base0, p, k, champ, taken, owned(own), rulesOf(rtaken), forced, baseStyle, listOrUndef(bought)),
  laterPicks: (champ, own, taken) => E.laterPicks(champ, owned(own), rulesOf(taken)),
  buyNow: (k, next, own, gold, champ, heal) => E.buyNow(k, next, owned(own), gold, champ ?? undefined, heal ?? undefined),
  skillUp: (order, pts, level, taken, champ, eCap, split, ranks) => E.skillUp(listOrUndef(order), pts, level, taken, champ, eCap ?? undefined, listOrUndef(split), listOrUndef(ranks)),
  whyBest: (id, champ, name, taken, why, profiles, ts) => E.whyBest(id, champ, name, taken, why, profiles, listOrUndef(ts)),
  luckyBuild: (champ) => E.luckyBuild(champ),
  mustHave: (champ) => [...E.mustHave(champ)],
  enemyStats: (enemies, level) => E.enemyStats(enemies, level ?? undefined),
  penSecond: (game, ids, finished, at, from, last) => E.penSecond(game, ids, finished, (id) => at[id] ?? 3, from ?? undefined, last),
  placeAfter: (list, i, n, leg) => E.__placeAfter(list, list[i], n, (x) => leg.includes(E.itemId(x.icon))),
  breakpoints: (enemies, level, magic, known, pool) => E.breakpoints(enemies, level, magic, new Set(known), new Set(pool)),
  situationLabel: (when) => E.situationLabel(listOrUndef(when)),
  startFor: (champ, taken, gold, k) => E.startFor(champ, taken, listOrUndef(gold), k),
  fillStart: (start, targets, gold, k) => E.fillStart(start, targets, gold, k.recipes),
  ord: (n) => E.__ord(n),
  splitFor: (order, split, taken) => E.splitFor(listOrUndef(order), listOrUndef(split), taken),
  withoutGated: (champ, gated, taken) => E.withoutGated(champ, (it) => gated.includes(E.itemId(it.icon)), rulesOf(taken)),
  lookups: (id, style) => ({
    share: E.STYLE_SHARE[style] ?? null, type: E.STYLE_TYPE[style] ?? null, name: E.STYLE_NAMES[style] ?? null, quest: E.QUEST_ITEMS[id] ?? null,
    reward: E.QUEST_REWARDS[id] ?? null, resist: E.RESIST_AUGMENTS[id] ?? null, disables: E.DISABLES[id] ?? null, slot: E.SLOT_AUGMENTS[id] ?? null,
    upgrades: E.UPGRADES[id] ?? null,
  }),
  table: (name, front) => {
    E.shiftTableFor(front);
    const t = { AUGMENT_ITEMS: E.AUGMENT_ITEMS, TYPE_SWITCH: E.TYPE_SWITCH, LEAN_IN: E.LEAN_IN, UPGRADE_TIMING: E.__UPGRADE_TIMING, CONVERTER_TIMING: E.CONVERTER_TIMING,
      AUGMENT_OPENS: E.AUGMENT_OPENS, GRIT_STACKS: E.GRIT_STACKS, CONVERTERS: E.CONVERTERS, CRIT_OVERCAP: E.CRIT_OVERCAP, CORE_STRICTNESS: E.CORE_STRICTNESS,
      BUY_SLOT: E.__BUY_SLOT, SIM_KIT_SHORT: [...E.SIM_KIT_SHORT], AUGMENT_SHIFT: E.AUGMENT_SHIFT, CRIT_CONVERTERS: [...E.CRIT_CONVERTERS], R_PASSIVE: [...E.R_PASSIVE],
      PAIR_MIN_RATE: E.PAIR_MIN_RATE, UPGRADES: E.UPGRADES };
    return t[name];
  },
};

mkdirSync(OUT, { recursive: true });
const calls = [], outs = [];
const call = (fn, args) => {
  const line = JSON.stringify({ fn, args });
  const out = JSON.stringify(W[fn](...resolve(JSON.parse(line).args))) ?? "null";
  calls.push(line);
  outs.push(out);
  return JSON.parse(out);
};

// mulberry32
let s0 = SEED >>> 0;
const rnd = () => { s0 = (s0 + 0x6d2b79f5) >>> 0; let t = s0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
const sample = (xs, n) => { const a = [...xs], out = []; while (a.length && out.length < n) out.push(a.splice(Math.floor(rnd() * a.length), 1)[0]); return out; };
const maybe = (p, x) => (rnd() < p ? x : null);

const K = { $feed: "damage-types" }, P = { $feed: "augment-picks" }, F = { $feed: "team-fit" }, WB = { $feed: "why-best" }, M = { $feed: "mechanism-profiles" };
const fit = feeds["team-fit"];
const fitIds = Object.keys(fit.champions);
const arch = (c) => fit.champions[c]?.[1] ?? [];
const marksmen = fitIds.filter((c) => arch(c).includes("Marksman"));
const catchers = fitIds.filter((c) => arch(c).some((a) => a === "Catcher" || a === "Vanguard"));
const magicChamps = Object.entries(kinds.champions).filter(([, m]) => m >= 0.8).map(([c]) => c);
const finished = Object.entries(kinds.recipes).filter(([, r]) => r[1] >= 2000).map(([id]) => Number(id));
const parts = Object.entries(kinds.recipes).filter(([, r]) => r[1] > 0 && r[1] < 1500).map(([id]) => Number(id));
const sustain = [...E.SUSTAIN_ITEMS], shields = [...E.SHIELD_ITEMS], cc = [...E.CC_ITEMS];
const PEN = [3135, 3137, 8010, 3036, 3033, 6694, 3302, 3071];
const BP_IDS = [3036, 3033, 6694, 3071, 3135, 3137, 3153, 6653, 4637];
const pairAugs = [...new Set(E.AUGMENT_ITEMS.map((p) => p.augment))];
const shiftAugs = Object.keys(E.AUGMENT_SHIFT).map(Number);
const SPECIAL = [1205, 205, 1206, 1029, 2018, 1004, 4, 1134, 134, 1337, 3081, 2141, 1361, 1156, 3265, 3264, 3263, 103, 1103, 150, 151, 3170, 3171, 3172, 1180, 2131, 1996, 1318];
const nicheTriggers = Object.values(picks.builds).flatMap((rows) => rows.flatMap((r) => r[5] ?? []));
const STYLES = ["onhit", "ap", "tank", "crit", "lethality", "fighter", "enchanter", "nope"];
const SITUATIONS = ["Vs magic damage", "Vs auto attacks", "Vs heavy crowd control", "Vs healing", "Vs physical damage", "Vs crit carries", "Vs tanks", "Vs shields", "With Dual Wield", "", null, "Vs burst"];
const itemId = E.itemId;
const ids = (list) => (list ?? []).filter((it) => it?.icon).map((it) => itemId(it.icon));

const enemiesFor = (champ, kind) => {
  const pool = kind === 1 ? marksmen : kind === 2 ? catchers : kind === 3 ? magicChamps : fitIds;
  const names = sample(pool.filter((x) => x.toLowerCase() !== champ.id.toLowerCase()), 5);
  while (names.length < 5) names.push(pick(fitIds));
  return names.map((c) => {
    const n = Math.floor(rnd() * 7);
    const items = sample(finished, n);
    if (rnd() < 0.3) items.push(pick(sustain));
    if (rnd() < 0.2) items.push(pick(shields));
    if (rnd() < 0.1 && items.length) items[0] += 220000;
    const e = { champ: rnd() < 0.05 ? "" : c, items };
    if (rnd() < 0.8) e.level = 1 + Math.floor(rnd() * 18);
    if (rnd() < 0.3) e.augments = sample([1180, 180, 2131, 1001, 1205, 1333], 2);
    // dctcStrength: strong channelers holding Don't Change the Channel (only these light Vs shields)
    if (rnd() < 0.05) { e.champ = pick(["AurelionSol", "Nunu", "Rammus"]); e.augments = [2131]; }
    return e;
  });
};

const takenFor = (champ, ck) => {
  const own = (picks.champions[ck] ?? []).map((r) => r[0]);
  const n = Math.floor(rnd() * 5);
  const t = sample(own, n);
  if (rnd() < 0.5) t.push(pick(pairAugs));
  if (rnd() < 0.4) t.push(pick(shiftAugs));
  if (rnd() < 0.3) t.push(pick(SPECIAL));
  if (rnd() < 0.15) t.push(pick(nicheTriggers));
  for (const a of champ.augmentStarts ?? []) if (rnd() < 0.05) t.unshift(a.augment);
  return [...new Set(t)];
};

// Tables and lookups
for (const name of ["AUGMENT_ITEMS", "TYPE_SWITCH", "LEAN_IN", "UPGRADE_TIMING", "CONVERTER_TIMING", "AUGMENT_OPENS", "GRIT_STACKS", "CONVERTERS", "CRIT_OVERCAP", "CORE_STRICTNESS", "BUY_SLOT", "SIM_KIT_SHORT", "CRIT_CONVERTERS", "R_PASSIVE", "PAIR_MIN_RATE", "UPGRADES"])
  call("table", [name, 0]);
call("table", ["AUGMENT_SHIFT", 0]);
call("table", ["AUGMENT_SHIFT", 2]);
for (const id of [...SPECIAL, 1319, 1320, 2157, 3150, 9999, 0])
  for (const st of STYLES) call("lookups", [id, st]);
for (const n of [1, 2, 3, 4, 5, 6, 11, 12, 13, 21, 0]) call("ord", [n]);
for (const w of SITUATIONS) call("situationLabel", [w]);
for (let i = 0; i < 60; i++) call("deadKinds", [sample(SPECIAL, 1 + Math.floor(rnd() * 4))]);
// Augment -> item pairs on every kind of champion
const SHARES = [null, { ap: 1, ad: 0 }, { ap: 0, ad: 1 }, { ap: 0.5, ad: 0.5 }, { ap: 0.8, ad: 0.2 }, { ap: 0.2, ad: 0.8 }, { ap: 0, ad: 0 }, { ap: 0.3, ad: 0.6 }];
for (const p of E.AUGMENT_ITEMS) for (const ts of SHARES) { call("pairFits", [p, ts]); call("pairOfKind", [p, ts]); call("augmentItemWhy", [E.pairOfKind(p, ts ?? undefined)]); }
call("augmentItemWhy", [{ augmentName: "X", itemName: "Y", rate: 0.155, base: 0.025, payoff: { dmg: 0.12, heal: -0.05, other: 0.5 } }]);
// Class builds over all styles
for (const st of STYLES) for (const magic of [false, true]) for (const t of [[], [1004], [2141]]) call("classBuild", [P, K, st, magic, t]);
for (let i = 0; i < 300; i++) call("shiftSure", [maybe(0.9, [rnd(), rnd() - 0.5, Math.floor(rnd() * 120), 5, (rnd() - 0.5) * 12, (rnd() - 0.5) * 12]), rnd() < 0.5 ? 0 : 1]);
for (let i = 0; i < 400; i++) call("shiftOf", [rnd() < 0.5 ? 0 : 2, sample(shiftAugs, 1 + Math.floor(rnd() * 3)), pick(finished)]);
for (let i = 0; i < 300; i++) {
  const start = sample(parts, Math.floor(rnd() * 3));
  if (rnd() < 0.05) start.push(999999);
  call("fillStart", [start, sample(finished, 1 + Math.floor(rnd() * 3)), 400 + Math.floor(rnd() * 3000), { $feed: "damage-types" }]);
}

for (const champ of champs) {
  const C = { $champ: champ.id };
  const ck = Object.keys(picks.champions).find((x) => x.toLowerCase() === champ.id.toLowerCase()) ?? champ.id;
  call("luckyBuild", [C]);
  call("mustHave", [champ.id]);
  call("mustHave", [champ.id.toUpperCase().replace(/[^A-Z]/g, "-")]);
  const core = ids(champ.items), all = [...new Set([...core, ...ids(champ.rest), ...ids(champ.full), ...ids(champ.later), ...ids(champ.situational)])];
  for (const id of all) call("whyBest", [id, champ.id, champ.name, takenFor(champ, ck), WB, M, champ.typeShare]);
  for (const id of sample(all, 3)) call("whyBest", [id + 220000, champ.id, champ.name, [], rnd() < 0.5 ? WB : null, rnd() < 0.5 ? M : null, null]);
  for (const want of [{ type: "ap" }, { type: "ad" }, ...STYLES.map((s) => ({ style: s, magic: rnd() < 0.5 }))])
    call("ownBuild", [champ.bought, P, K, [], want]);
  call("ownBuild", [null, P, K, [], { type: "ap" }]);
  for (let s = 0; s < STATES; s++) {
    const kind = s % 4;
    const enemies = enemiesFor(champ, kind);
    const taken = takenFor(champ, ck);
    const level = 1 + Math.floor(rnd() * 18);
    const fitArg = rnd() < 0.85 ? F : null;
    const skip = sample(all, Math.floor(rnd() * 3));
    const ownSet = rnd() < 0.2 ? { plain: sample([...core, ...parts.slice(0, 40)], 3) } : sample([...core, ...sample(parts, 4), ...sample(finished, 2)], Math.floor(rnd() * 5));
    call("triggers", [K, fitArg, enemies]);
    // duoCover: a teammate's chance of bringing anti-heal (no random draw, so the cases after it stay the same)
    call("triggers", [K, fitArg, enemies, [{ champ: "Lillia", level, items: [], antiHealSoon: s % 2 ? 0.7 : 0.3 }]]);
    call("situational", [rnd() < 0.5 ? 0 : 2, C, K, fitArg, enemies, taken, skip, rnd() < 0.6]);
    call("enemyStats", [enemies, rnd() < 0.3 ? null : level]);
    call("breakpoints", [enemies, level, rnd() < 0.5, [...sample(BP_IDS, 5), ...core], []]);
    call("penSecond", [{ champ: champ.id, enemies, ...(rnd() < 0.7 ? { level } : {}) }, sample(PEN, 1 + Math.floor(rnd() * 8)), Math.floor(rnd() * 5),
      Object.fromEntries(sample(PEN, 4).map((id) => [id, 1 + Math.floor(rnd() * 6)])), maybe(0.3, 1 + Math.floor(rnd() * 3)), 3 + Math.floor(rnd() * 4)]);
    call("laterPicks", [C, ownSet, taken]);
    const base0 = rnd() < 0.7 ? champ.items : (pick(champ.builds ?? [])?.items ?? champ.items);
    const forced = maybe(0.4, { style: pick(STYLES), because: "Because", magic: rnd() < 0.5, ...(rnd() < 0.5 ? { type: pick(["ap", "ad"]) } : {}) });
    const baseStyle = maybe(0.3, pick([champ.builds?.[0]?.style ?? null, pick(STYLES)]));
    call("pickBuild", [base0, P, K, champ.id, taken, ownSet, taken, forced, baseStyle, rnd() < 0.9 ? champ.bought : null]);
    const next = pick([...core, ...all]);
    call("buyNow", [K, next ?? 3031, sample([...parts, ...(kinds.recipes[next]?.[2] ?? [])], 2), Math.floor(rnd() * 3500), rnd() < 0.8 ? champ.id : null, rnd() < 0.3]);
    const gameItems = sample([...core, ...sample(finished, 3), ...sample(parts, 2)], Math.floor(rnd() * 6));
    const allies = sample(fitIds, 4).map((a) => ({ champ: a, level: 1 + Math.floor(rnd() * 18) }));
    if (rnd() < 0.2) allies[0].champ = "Ornn";
    const game = { champ: rnd() < 0.05 ? "Ornn" : champ.id, items: gameItems, ...(rnd() < 0.8 ? { level } : {}), allies, ...(rnd() < 0.3 ? { offer: [3081, pick(taken) ?? 1001] } : {}) };
    const slotTaken = rnd() < 0.3 ? [...taken, 1337] : taken;
    call("slotCue", [game, slotTaken, champ.items, champ.destiny ? itemId(champ.destiny.icon) : null, rnd() < 0.95 ? K : null]);
    if (s === 0) call("slotCue", [{ ...game, items: [...core.slice(1), ...core.slice(0, 1)], offer: [3081] }, slotTaken, champ.items, core[1] ?? null, K]);
    // masterworkOrder: Ornn's teammates, each holding items of their own builds (so the simulator table has rows) and parts
    const mwAllies = sample(champs, 4).map((c) => ({ champ: c.id, level: 1 + Math.floor(rnd() * 18),
      items: sample([...(c.items ?? []).map((x) => itemId(x.icon)), ...parts], Math.floor(rnd() * 5)) }));
    call("masterworkOrder", [{ champ: rnd() < 0.9 ? "Ornn" : champ.id, items: gameItems, ...(rnd() < 0.9 ? { level: 11 + Math.floor(rnd() * 9) } : {}), allies: mwAllies }, rnd() < 0.95 ? K : null]);
    const gold = rnd() < 0.3 ? null : 1000 + Math.floor(rnd() * 1500);
    call("startFor", [C, rnd() < 0.5 ? taken : (champ.augmentStarts?.length ? [pick(champ.augmentStarts).augment] : []), gold, rnd() < 0.9 ? K : null]);
    const pts = [0, 1, 2, 3].map((i) => Math.floor(rnd() * (i === 3 ? 4 : 6)));
    const split = maybe(0.4, { first: pick(["Q", "W", "E", "R"]), points: 1 + Math.floor(rnd() * 4), ...(rnd() < 0.5 ? { weak: true } : {}) });
    const ranks = maybe(0.2, pick([[5, 5, 5, 3], [6, 6, 6, 6], [5, 5, 5, 4], [5, 5, 5, 1], [5, 5, 5]]));
    call("skillUp", [champ.skills, pts, level, taken, champ.id, maybe(0.3, 1 + Math.floor(rnd() * 5)), split, ranks]);
    call("skillUp", [champ.skills, [0, 0, 0, 0], 1 + Math.floor(rnd() * 3), rnd() < 0.3 ? [1004] : [], champ.id, null, split, ranks]);
    call("splitFor", [champ.skills, split, [...taken, ...sample([103, 1150, 151, 3170, 3172], 1)]]);
    const gated = sample(all, Math.floor(rnd() * 3));
    if (s === 0) call("withoutGated", [C, gated, taken]);
    const list = [...(champ.items ?? []), ...(champ.rest ?? [])];
    if (list.length) call("placeAfter", [list, Math.floor(rnd() * list.length), Math.floor(rnd() * 5), sample(core, 3)]);
  }
}

writeFileSync(join(OUT, "calls.jsonl"), calls.join("\n") + "\n");
writeFileSync(join(OUT, "outs.jsonl"), outs.join("\n") + "\n");
const counts = {};
for (const l of calls) { const f = JSON.parse(l).fn; counts[f] = (counts[f] ?? 0) + 1; }
console.log(`build_path cases: ${calls.length}, engine ${E.ENGINE_VERSION} -> ${OUT}`, JSON.stringify(counts));
