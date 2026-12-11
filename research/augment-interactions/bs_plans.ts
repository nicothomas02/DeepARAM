// Engine paths for many (champion, augments) asks at once, with and without the augments (best_score.py inputs).
// cd web && npx vite-node --config vitest.config.ts ../research/augment-interactions/bs_plans.ts <asks.json> <out.json>
// asks.json: [{"champ": "<champion name or id, any case>", "augs": [augment id or 0 for none]}]
import { readFileSync, writeFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { plan, itemId } from "@/lib/engine/build-engine";
const k = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const main = async () => {
  const champs = (await overlayGET().json()).champions, kinds = await kindsGET().json(), picks = await picksGET().json();
  const by = new Map<string, any>();
  for (const c of champs) { by.set(k(c.id), c); if (c.name) by.set(k(c.name), c); }
  const asks = JSON.parse(readFileSync(process.argv[2], "utf8")) as { champ: string; augs: number[] }[];
  const base = new Map<string, number[]>();
  const out: unknown[] = [];
  for (const { champ, augs } of asks) {
    const c = by.get(champ); if (!c) { out.push({ champ, augs, error: 1 }); continue; }
    const run = (taken: number[]) => { const p = plan({ champ: c, kinds, picks, fit: null, game: { champ: c.id, items: [] }, taken });
      return { path: p.path.map((x: { icon: string | null }) => itemId(x.icon)), swaps: p.swaps.map((s: any) => itemId(s.item.icon)) }; };
    if (!base.has(champ)) base.set(champ, run([]).path);
    out.push({ champ, augs, without: base.get(champ), with: augs[0] ? run(augs) : null });
  }
  writeFileSync(process.argv[3], JSON.stringify(out));
};
main();
