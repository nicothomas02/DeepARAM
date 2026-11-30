// Parity: the native engine host (QuickJS, tests/engine_eval.cpp) answers exactly like node for the companion's
// calls (E.plan, E.rankAugments, E.enemyMagic) on the site's live data, for several champions and game states; so does
// the same host with those calls routed to the C++ engine (engine_eval --native, the overlay's native route).
// Usage: node tests/parity.mjs <engine_eval binary> [data dir]  (downloads the data files when no dir is given)
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const ENGINE = join(here, "../../desktop/ui/engine.js");
const [bin, dataArg] = process.argv.slice(2);
const FILES = ["overlay.json", "damage-types.json", "augment-picks.json", "team-fit.json", "mechanism-profiles.json", "why-best.json"];
let data = dataArg;
if (!data) {
  data = mkdtempSync(join(tmpdir(), "deeparam-data-"));
  for (const f of FILES) {
    const r = await fetch(`https://deeparam.com/data/${f}`);
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    writeFileSync(join(data, f), Buffer.from(await r.arrayBuffer()));
  }
}
const globals = {};
for (const f of readdirSync(data).filter((f) => f.endsWith(".json")))
  globals[f.replace(/\.json$/, "").replace(/[^A-Za-z0-9]/g, "_")] = JSON.parse(readFileSync(join(data, f), "utf8"));
const ctx = vm.createContext({ ...globals });
vm.runInContext(readFileSync(ENGINE, "utf8"), ctx);

const champs = ["Caitlyn", "Ahri", "Garen", "Nami", "Kaisa", "Sion"];
const cases = [];
for (const c of champs) {
  const game = (t, items, level) => `{ t: ${t}, champ: ${JSON.stringify(c)}, level: ${level}, dead: false, gold: 1200, items: ${JSON.stringify(items)}, enemies: [{champ:"Ahri",items:[]},{champ:"Garen",items:[3068]},{champ:"Lux",items:[]},{champ:"Jinx",items:[3031]},{champ:"Leona",items:[]}] }`;
  const champ = `overlay.champions.find((x) => x.id.toLowerCase() === ${JSON.stringify(c.toLowerCase())})`;
  for (const [t, items, level] of [[60, [], 3], [600, [3006, 3031], 11]])
    cases.push(`DeepEngine.plan({ champ: ${champ}, kinds: damage_types, picks: augment_picks, fit: team_fit, game: ${game(t, items, level)}, taken: [], why: why_best, profiles: mechanism_profiles })`);
  // the champion's key found here, not in the expression: with --native the host drops its copy of augment_picks
  const ck = Object.keys(globals.augment_picks.champions).find((k) => k.toLowerCase() === c.toLowerCase());
  cases.push(ck ? `DeepEngine.rankAugments(augment_picks, ${JSON.stringify(ck)}, [], { seen: [], items: [] }).slice(0, 12)` : "null");
}
cases.push(`DeepEngine.enemyMagic(damage_types, [{champ:"Ahri",items:[]},{champ:"Garen",items:[3068]},{champ:"Lux",items:[]}])`);

const dir = mkdtempSync(join(tmpdir(), "deeparam-expr-"));
let bad = 0;
cases.forEach((expr, i) => {
  const want = JSON.stringify(vm.runInContext(`(${expr})`, ctx)) ?? "null";
  const f = join(dir, `${i}.js`);
  writeFileSync(f, expr);
  // QuickJS running engine.js, then the same host routing the engine calls to the C++ engine (the overlay's route)
  for (const mode of ["quickjs", "c++"]) {
    const got = execFileSync(bin, [ENGINE, data, f, ...(mode === "c++" ? ["--native"] : [])], { maxBuffer: 64 << 20 }).toString().trim();
    if (got !== want) {
      bad++;
      console.error(`DIFF case ${i} (${mode}): ${expr.slice(0, 120)}\n  node:   ${want.slice(0, 300)}\n  ${mode}: ${got.slice(0, 300)}`);
    }
  }
});
console.log(`${2 * cases.length - bad}/${2 * cases.length} identical (QuickJS and the C++ route)`);
process.exit(bad ? 1 : 0);
