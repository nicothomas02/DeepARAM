// Which engine rules earn their place: switches each RULES entry off, one at a time, and replays the same calls. A rule
// whose answers never change does nothing on those calls: its condition never comes up, a later step undoes it, or
// another rule already covers it. A rule's own "applied" tag can't tell these apart (it says the rule ran, and about
// half the rules carry no tag), so the answers decide.
//
//   node apps/native/engine/tools/rule-use.mjs --feeds <dir> --calls <calls.jsonl> [--out rules.json] [--sample 0]
//     [--only ruleA,ruleB] [--jobs 4] [--engine <engine.js>]
//
// <dir> and calls.jsonl are golden.mjs's (web/scripts/dump-feeds.ts, golden.mjs --out). --sample N replays every Nth
// call first and the rest only for rules that changed nothing there. "answers" counts any difference, "advice" only
// what the player acts on (items, order, start, skills, shop tips; for the other calls the whole answer).
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../../..");
const FEEDS = ["overlay", "damage-types", "augment-picks", "team-fit", "mechanism-profiles", "why-best"];
const RULE = /^\s*(\w+): \{\s*source: "[^"]+",\s*on: true\b/gm;

/** The names of the rules that are on in a bundle. @param {string} js */
export const rulesOn = (js) => [...js.matchAll(RULE)].map((m) => m[1]);
/** The bundle with one rule off. The text is changed, not RULES at run time: some tables read RULES as they load.
 *  @param {string} js @param {string} name */
export const switchOff = (js, name) => {
  const out = js.replace(new RegExp(`(\\n\\s*${name}: \\{\\s*source: "[^"]+",\\s*on: )true\\b`), "$1false");
  if (out === js) throw new Error(`rule-use: ${name} isn't an "on" rule in this bundle`);
  return out;
};

if (isMainThread) {
  const argv = process.argv.slice(2);
  const opt = (/** @type {string} */ k, /** @type {string} */ d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
  const [feeds, calls] = [opt("feeds", ""), opt("calls", "")];
  if (!feeds || !calls) throw new Error("usage: rule-use.mjs --feeds <dir> --calls <calls.jsonl>");
  const js = readFileSync(opt("engine", join(repo, "apps/desktop/ui/engine.js")), "utf8");
  const only = opt("only", "");
  const queue = rulesOn(js).filter((r) => !only || only.split(",").includes(r));
  const total = queue.length;
  /** @type {Record<string, unknown>[]} */
  const rows = [];
  const jobs = Math.min(Number(opt("jobs", "4")), queue.length);
  await Promise.all(Array.from({ length: jobs }, () => new Promise((done, fail) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { js, feeds, calls, sample: Number(opt("sample", "0")) } });
    const next = () => { const r = queue.shift(); if (r) w.postMessage(r); else { w.terminate(); done(undefined); } };
    w.on("message", (m) => { if (m !== "ready") rows.push(m); next(); });
    w.on("error", fail);
  })));
  rows.sort((a, b) => Number(a.advice) - Number(b.advice) || Number(a.answers) - Number(b.answers) || String(a.rule).localeCompare(String(b.rule)));
  if (opt("out", "")) writeFileSync(opt("out", ""), JSON.stringify(rows, null, 1) + "\n");
  for (const r of rows) console.log(`${String(r.rule).padEnd(22)} advice ${r.advice} answers ${r.answers} of ${r.calls}${r.first ? `  first: ${r.first}` : ""}`);
  console.log(`rule-use: ${total} rules on, ${rows.filter((r) => !r.answers).length} changed nothing, ${rows.filter((r) => r.answers && !r.advice).length} changed only the wording`);
} else {
  const { js, feeds: dir, calls: file, sample } = workerData;
  const feeds = Object.fromEntries(FEEDS.map((n) => [n, JSON.parse(readFileSync(join(dir, `${n}.json`), "utf8"))]));
  const champs = new Map(feeds.overlay.champions.map((/** @type {{id: string}} */ c) => [c.id.toLowerCase(), c]));
  /** @param {any} v @returns {any} */
  const resolve = (v) => {
    if (Array.isArray(v)) return v.map(resolve);
    if (!v || typeof v !== "object") return v;
    if (v.$undefined === true) return undefined;
    if (typeof v.$feed === "string") return feeds[v.$feed] ?? null;
    if (typeof v.$champ === "string") return champs.get(v.$champ.toLowerCase());
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x)]));
  };
  const load = (/** @type {string} */ src) => { const c = vm.createContext({ console }); vm.runInContext(src, c); return c.DeepEngine; };
  const base = load(js);
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((c) => typeof base[c.fn] === "function");
  const step = sample > 1 ? sample : 1;
  const passes = [lines.filter((_, i) => i % step === 0), lines.filter((_, i) => i % step !== 0)];
  const icon = (/** @type {any} */ x) => x?.icon ?? null;
  // hashes: a season of games is tens of thousands of answers per worker
  const digest = (/** @type {unknown} */ x) => createHash("md5").update(JSON.stringify(x) ?? "").digest("base64");
  /** The answer without its rule tags, and the part of it the player acts on. */
  const answer = (/** @type {any} */ E, /** @type {any} */ c) => {
    let r;
    try { r = E[c.fn](...c.args.map(resolve)); } catch (e) { r = { threw: String(e) }; }
    if (Object.prototype.toString.call(r) === "[object Set]") r = [...r];
    if (c.fn !== "plan" || !r?.path) { const s = digest(r); return [s, s]; }
    const { rules: _tags, ...rest } = r;
    return [digest(rest), digest([r.path.map(icon), r.next.map(icon), (r.start ?? []).map?.(icon) ?? r.start, r.skills, (r.swaps ?? []).map((/** @type {any} */ s) => icon(s.item)),
      // a skill tip names its ability in the text
      r.tips.map((/** @type {any} */ t) => [t.kind, t.item, t.item2, t.kind === "skill" ? t.text : null])])];
  };
  /** plan() carries state between calls, so each pass runs in order on its own fresh engine. @type {any[]} */
  const want = [];
  const run = (/** @type {string} */ src, /** @type {number} */ p) => { const E = load(src); return passes[p].map((c) => answer(E, c)); };
  parentPort?.on("message", (rule) => {
    const src = switchOff(js, rule);
    const row = { rule, advice: 0, answers: 0, calls: 0, first: "" };
    for (const p of [0, 1]) {
      if (p && (row.answers || !passes[1].length)) break;
      want[p] ??= run(js, p);
      run(src, p).forEach(([all, act], i) => {
        row.calls++;
        if (all !== want[p][i][0]) { row.answers++; row.first ||= `${passes[p][i].g ?? ""} ${passes[p][i].fn} ${passes[p][i].args[0]?.champ?.$champ ?? passes[p][i].args[1] ?? ""}`.trim().slice(0, 60); }
        if (act !== want[p][i][1]) row.advice++;
      });
    }
    parentPort?.postMessage(row);
  });
  parentPort?.postMessage("ready");
}
