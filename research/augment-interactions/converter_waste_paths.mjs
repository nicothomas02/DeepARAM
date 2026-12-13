// The engine's own path for every champion whose build a converter augment (escAPADe, ADAPt) switches to another
// style (plan() with the augment held, level 11, nothing bought), for converter_waste.py.
//   [ENGINE=main build-engine.js] node research/augment-interactions/converter_waste_paths.mjs <feeds dir> > research/augment-interactions/converter-waste/paths.json
// <feeds dir>: the six site feeds (web: npx vite-node --config vitest.config.ts scripts/dump-feeds.ts <dir>).
import { readFileSync } from "node:fs";
import vm from "node:vm";
const feeds = process.argv[2];
const j = (n) => JSON.parse(readFileSync(`${feeds}/${n}.json`, "utf8"));
const here = new URL(".", import.meta.url).pathname;
const ctx = vm.createContext({ TextEncoder, TextDecoder, atob, console });
// ENGINE: a bundle without this PR's rows (the paths must be the switched paths before converterBeats changes them)
vm.runInContext(readFileSync(process.env.ENGINE ?? `${here}../../web/public/engine/build-engine.js`, "utf8") + ";this.E=DeepEngine;", ctx);
const E = ctx.E;
const K = j("damage-types"), P = j("augment-picks"), F = j("team-fit"), W = j("why-best"), M = j("mechanism-profiles"), O = j("overlay");
const augs = JSON.parse(readFileSync(`${here}../../simulator/data/augments.json`, "utf8")).augments;
const conv = Object.entries(augs).filter(([, a]) => a.effects?.ap_to_ad || a.effects?.ad_to_ap).map(([key, a]) => ({ key, id: a.id }));
const idOf = (it) => Number(String(it.icon ?? "").match(/(\d+)\.png/)?.[1] ?? 0) % 220000;
const out = [];
for (const c of O.champions) for (const a of conv) {
  const g = { champ: c.id, items: [], level: 11, gold: 0, t: 600, dead: false };
  let p;
  try { p = E.plan({ champ: c, kinds: K, picks: P, fit: F, game: g, taken: [a.id], why: W, profiles: M }); } catch { continue; }
  if (!p.switched) continue;
  out.push({ champ: c.id, augment: a.key, augmentId: a.id, style: p.switched.style, path: p.path.map(idOf), bought: (c.bought ?? []).map(([i]) => i) });
}
process.stdout.write(JSON.stringify(out, null, 1) + "\n");
