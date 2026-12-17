// Each champion's planned path (no augment held, nothing bought), for scripts that test an item at the app's own
// decisions (crit_heal_opens.py). cd web && npx vite-node --config vitest.config.ts ../research/breakpoints/plan_paths.ts out.json [lists.json]
// lists.json (optional): every item each champion's lists hold (items, rest, full), which a later data push can move onto
// the path (hsp_opens.py: Yuumi's Shurelya's Battlesong came back as her 6th item on 2026-12-17 with no opening for it).
import { writeFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { plan, itemId } from "@/lib/engine/build-engine";
const main = async () => {
  const champs = (await overlayGET().json()).champions, kinds = await kindsGET().json(), picks = await picksGET().json();
  const out: Record<string, number[]> = {};
  for (const c of champs) out[c.id] = plan({ champ: c, kinds, picks, fit: null, game: { champ: c.id, items: [] }, taken: [] }).path.map((x: { icon: string | null }) => itemId(x.icon));
  writeFileSync(process.argv[2], JSON.stringify(out));
  if (process.argv[3]) {
    const lists: Record<string, number[]> = {};
    for (const c of champs) lists[c.id] = [...(c.items ?? []), ...(c.rest ?? []), ...(c.full ?? [])].map((x: { icon: string | null }) => itemId(x.icon)).filter((i: number) => i > 0);
    writeFileSync(process.argv[3], JSON.stringify(lists));
  }
};
main();
