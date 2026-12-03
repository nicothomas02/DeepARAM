// Which engine rules move the plan most (research/weights, Nico 2026-11-30: fit every weight and threshold to real
// matches, starting with the ones that matter most). Each champion's plan in a few states (no augment, its top
// augment of each tier, and the nine converter augments) with every rule on, then with one rule off at a time:
// how many paths change, and how many change in the first three items.
//   cd web && npx vite-node --config vitest.config.ts ../research/weights/rule_ablation.ts out.json
import { writeFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { plan, itemId, RULES } from "@/lib/engine/build-engine";
const CONVERTERS = [2010, 1029, 1048, 1205, 1206, 2018, 3059, 3018, 2016];
type Rule = { on: boolean; source: string };
const main = async () => {
  const champs = (await overlayGET().json()).champions, kinds = await kindsGET().json(), picks = await picksGET().json();
  const states: { c: unknown; id: string; taken: number[] }[] = [];
  for (const c of champs) {
    // the top augment of each tier the overlay lists (prismatic, gold, silver), by DeepScore
    const own = Object.values((c.augments ?? {}) as Record<string, { id: number }[]>).map((xs) => xs[0]?.id).filter((x): x is number => !!x);
    for (const t of [[], ...own.map((a) => [a]), ...CONVERTERS.map((a) => [a])]) states.push({ c, id: c.id, taken: t });
  }
  const run = () => states.map((s) => plan({ champ: s.c, kinds, picks, fit: null, game: { champ: s.id, items: [] }, taken: s.taken } as never).path.map((x: { icon: string | null }) => itemId(x.icon)));
  const base = run();
  const rules = RULES as Record<string, Rule>;
  const out: Record<string, { source: string; changed: number; core3: number }> = {};
  for (const [name, r] of Object.entries(rules)) {
    if (!r.on) continue;
    r.on = false;
    let alt: number[][] | null = null;
    try { alt = run(); } catch { /* a rule others depend on */ }
    r.on = true;
    if (!alt) { out[name] = { source: r.source, changed: -1, core3: -1 }; continue; }
    let changed = 0, core3 = 0;
    alt.forEach((p, i) => { if (p.join() !== base[i].join()) changed++; if (p.slice(0, 3).join() !== base[i].slice(0, 3).join()) core3++; });
    out[name] = { source: r.source, changed, core3 };
    console.log(name, r.source, changed, core3);
  }
  writeFileSync(process.argv[2], JSON.stringify({ states: states.length, rules: out }, null, 1));
};
main();
