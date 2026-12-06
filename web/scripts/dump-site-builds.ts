// Writes every champion's builds as its champion page shows them on the live patch: one six-item build per build tab
// (boots, the three core items, the two after them), the default tab first. The PBE build preview
// (simulator/tools/pbe_preview.py, Nico 2026-12-01) re-runs these exact builds on the test server's numbers in the
// simulator, so the PBE tab can say which of the site's own builds move next patch. Live data only: nothing PBE goes in.
// Usage: vite-node --config vitest.config.ts scripts/dump-site-builds.ts <out.json>
import { writeFileSync } from "node:fs";
import { championPage } from "../src/lib/champion-page";
import championNames from "../src/data/champion-names.json";
import championIds from "../src/data/champion-ids.json";

const out = process.argv[2];
if (!out) throw new Error("usage: dump-site-builds.ts <out.json>");

type Row = { items: number[]; boots?: number | null; rest?: number[] };
// The build tab's full path: boots first (a champion whose players skip boots has none), core, then the rest.
const six = (r: Row | undefined | null) => (r ? [...(r.boots ? [r.boots] : []), ...r.items, ...(r.rest ?? [])].slice(0, 6) : []);

const champions: Record<string, unknown> = {};
for (const alias of Object.keys(championNames as Record<string, string>)) {
  const p = championPage(alias);
  if (!p) continue;
  // Two or more build tabs: each tab's own build, default first. One build: the card's best core.
  const builds = p.builds.length
    ? [...p.builds]
        .sort((a, b) => Number(b.main) - Number(a.main))
        .map((b) => ({ style: b.style, default: b.main, niche: !!b.niche, deepScore: b.deepScore, share: b.share, items: six(b.core) }))
    : p.core?.[0]
      ? [{ style: "", default: true, niche: false, deepScore: p.core[0].deepScore ?? null, share: 1, items: six(p.core[0]) }]
      : [];
  if (builds.length) champions[alias] = { id: (championIds as Record<string, number>)[alias], name: (championNames as Record<string, string>)[alias], builds };
}
writeFileSync(out, JSON.stringify({ about: "Each champion's build tabs as its live champion page shows them (web/scripts/dump-site-builds.ts).", champions }, null, 1));
console.log(`dump-site-builds: ${Object.keys(champions).length} champions -> ${out}`);
