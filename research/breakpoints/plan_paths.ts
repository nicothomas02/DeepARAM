// Each champion's planned path (no augment held, nothing bought), for scripts that test an item at the app's own
// decisions (crit_heal_opens.py). cd web && npx vite-node --config vitest.config.ts ../research/breakpoints/plan_paths.ts out.json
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
};
main();
