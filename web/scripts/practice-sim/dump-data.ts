// Practice game (owner tool, a private claude.ai artifact): dumps the data the engine reads in the apps, plus the
// owner-only augment win rates, into one JSON file. Run with vite-node from web/:
//   npx vite-node --config vitest.config.ts scripts/practice-sim/dump-data.ts <out-dir>
// The output is never served by the site (owner numbers stay off deeparam.com).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { GET as whyGET } from "@/app/data/why-best.json/route";
import { GET as profGET } from "@/app/data/mechanism-profiles.json/route";
import { championPage } from "@/lib/champion-page";
import { champList } from "@/lib/champions";
import { ownerPoints } from "@/lib/owner-points";

const out = process.argv[2] ?? "/tmp/practice-data";
mkdirSync(out, { recursive: true });
const json = async (r: Response | Promise<Response>) => (await r).json();
const overlay = await json(overlayGET());
const kinds = await json(kindsGET());
const picks = await json(picksGET());
const fit = await json(fitGET());
const why = await json(whyGET());
const profiles = await json(profGET());
// Owner-only: each augment's real win rate and games on each champion, and its win-rate boost (owner view).
const op = ownerPoints();
const wr: Record<string, Record<string, [number | null, number | null, number | null]>> = {};
for (const { id: alias } of champList()) {
  const p = championPage(alias);
  if (!p?.augments.length) continue;
  const rows: Record<string, [number | null, number | null, number | null]> = {};
  for (const a of p.augments) {
    const w = a.pooled?.winRate ?? a.winRate ?? null, g = a.pooled?.games ?? a.games ?? null;
    rows[a.id] = [w === null ? null : Math.round(w * 10000) / 10000, g === null ? null : Math.round(g), op.champions[alias]?.rows[a.id]?.[0] ?? null];
  }
  wr[alias] = rows;
}
for (const [name, d] of Object.entries({ overlay, kinds, picks, fit, why, profiles, owner: { winRates: wr } }))
  writeFileSync(join(out, `${name}.json`), JSON.stringify(d));
console.log("done", Object.keys(wr).length, "champions");
