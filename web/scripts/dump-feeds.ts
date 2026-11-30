// Writes the engine's input feeds (/data/*.json) straight from their route handlers into a folder, with no next
// build and no network. The native app's parity check (apps/native/tests/parity.mjs) uses it in CI, where
// deeparam.com's bot check answers GitHub runners with 403.
// Usage: vite-node --config vitest.config.ts scripts/dump-feeds.ts <out dir>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as overlay from "../src/app/data/overlay.json/route";
import * as damageTypes from "../src/app/data/damage-types.json/route";
import * as augmentPicks from "../src/app/data/augment-picks.json/route";
import * as teamFit from "../src/app/data/team-fit.json/route";
import * as mechanismProfiles from "../src/app/data/mechanism-profiles.json/route";
import * as whyBest from "../src/app/data/why-best.json/route";

const out = process.argv[2];
if (!out) throw new Error("usage: dump-feeds.ts <out dir>");
mkdirSync(out, { recursive: true });
const feeds: [string, { GET: () => Response | Promise<Response> }][] = [
  ["overlay.json", overlay], ["damage-types.json", damageTypes], ["augment-picks.json", augmentPicks],
  ["team-fit.json", teamFit], ["mechanism-profiles.json", mechanismProfiles], ["why-best.json", whyBest],
];
for (const [name, mod] of feeds) {
  const res = await mod.GET();
  writeFileSync(join(out, name), Buffer.from(await res.arrayBuffer()));
}
console.log(`dump-feeds: ${feeds.length} feeds -> ${out}`);
