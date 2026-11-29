// Each champion's planned path with each converter augment held (research/rule-audit): run before and after a
// converter-timing.json change and diff the two outputs.
import { writeFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { plan, itemId, RULES } from "@/lib/engine/build-engine";
const AUGS = [2010, 1029, 1048, 1205, 1206, 2018, 3059, 3018, 2016];
const main = async () => {
  // OFF=rule1,rule2 turns those engine rules off for the run
  for (const r of (process.env.OFF ?? "").split(",").filter(Boolean)) (RULES as Record<string, { on: boolean }>)[r].on = false;
  const champs = (await overlayGET().json()).champions, kinds = await kindsGET().json(), picks = await picksGET().json();
  const out: Record<string, number[]> = {};
  for (const c of champs) for (const a of AUGS) {
    const r = plan({ champ: c, kinds, picks, fit: null, game: { champ: c.id, items: [] }, taken: [a] });
    out[`${c.id} ${a}`] = r.path.map((x: { icon: string | null }) => itemId(x.icon));
  }
  writeFileSync(process.argv[2], JSON.stringify(out));
};
main();
