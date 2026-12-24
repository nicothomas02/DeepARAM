// Planned items the engine changes for one held augment (rule augmentCloseCall): for every champion and every augment
// in its pool with item points, the opening plan with the rule off and on.
//   node research/synergy-scan/close_call_swaps.mjs <feeds dir> <augment-item-points.json> <out.json>
//   ... <out.json> augmentBoots [<item-real-lead.json>]    # the boots rule instead, with the leads of an older patch
// Give a points file made from an older patch to get swaps a later patch can score (close_call_test.py).
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const repo = join(dirname(fileURLToPath(import.meta.url)), "../..");
const [feedsDir, pointsFile, out, rule = "augmentCloseCall", leadFile] = process.argv.slice(2);
const { build } = createRequire(join(repo, "web/package.json"))("esbuild");
const bundle = await build({
  entryPoints: [join(repo, "web/src/lib/engine/build-engine.ts")], bundle: true, format: "iife", globalName: "DeepEngine",
  target: "es2020", write: false,
  plugins: [{ name: "points", setup: (b) => {
    b.onResolve({ filter: /augment-item-points\.json$/ }, () => ({ path: resolve(pointsFile) }));
    if (leadFile) b.onResolve({ filter: /item-real-lead\.json$/ }, () => ({ path: resolve(leadFile) }));
  } }],
});
const ctx = vm.createContext({ console });
vm.runInContext(bundle.outputFiles[0].text, ctx);
const E = ctx.DeepEngine;
const feed = (n) => JSON.parse(readFileSync(join(feedsDir, `${n}.json`), "utf8"));
const [overlay, kinds, picks, fit, why, profiles] = ["overlay", "damage-types", "augment-picks", "team-fit", "why-best", "mechanism-profiles"].map(feed);
const points = JSON.parse(readFileSync(pointsFile, "utf8"))[rule === "augmentBoots" ? "boots" : "augments"];
const ids = (p) => p.path.map((x) => E.ownedId(E.itemId(x.icon)));
const rows = [];
let plans = 0;
for (const champ of overlay.champions) {
  const pool = Object.keys(picks.champions).find((c) => c.toLowerCase() === champ.id.toLowerCase());
  const have = new Set((picks.champions[pool]?.augments ?? picks.champions[pool] ?? []).map((a) => String(Array.isArray(a) ? a[0] : a.id ?? a)));
  for (const a of Object.keys(points)) {
    if (have.size && !have.has(a)) continue;
    const run = (on) => {
      E.RULES[rule].on = on;
      return E.plan({ champ, kinds, picks, fit, game: { t: 60, champ: champ.id, level: 3, dead: false, gold: 0, items: [], enemies: [], allies: [] }, taken: [Number(a)], why, profiles });
    };
    plans++;
    const off = run(false), on = run(true);
    const x = ids(off), y = ids(on);
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    rows.push({ champ: champ.id, augment: a, off: x, on: y, out: x.filter((i) => !y.includes(i)), in: y.filter((i) => !x.includes(i)), why: on.path.map((p, n) => on.pathWhy?.[n] ?? on.why?.[n] ?? "").filter((w) => /do(es)? better with it/.test(w)) });
  }
}
writeFileSync(out, JSON.stringify({ plans, rows }));
console.log(`${plans} champion-augment plans, ${rows.length} change`);
