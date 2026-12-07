// The shared build engine's path for champions holding given augments (nothing bought), with and without them.
// cd web && npx vite-node --config vitest.config.ts ../research/augment-interactions/engine_plan.ts <in.json> <out.json>
// in.json: [{"champ": "<overlay champion id>", "augs": [augment ids]}, ...]
import { readFileSync, writeFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { plan, itemId } from "@/lib/engine/build-engine";
const main = async () => {
  const champs = (await overlayGET().json()).champions, kinds = await kindsGET().json(), picks = await picksGET().json();
  const byId = new Map(champs.map((c: { id: string }) => [c.id.toLowerCase(), c]));
  const asks = JSON.parse(readFileSync(process.argv[2], "utf8")) as { champ: string; augs: number[] }[];
  const out = asks.map(({ champ, augs }) => {
    const c = byId.get(champ.toLowerCase());
    if (!c) return { champ, error: "unknown champion" };
    const run = (taken: number[]) => {
      const p = plan({ champ: c, kinds, picks, fit: null, game: { champ: (c as { id: string }).id, items: [] }, taken });
      return { path: p.path.map((x: { icon: string | null }) => itemId(x.icon)), coreLen: p.coreLen, why: p.why, switched: p.switched,
        timing: p.timing, swaps: p.swaps.map((s) => ({ ...s })), rules: p.rules };
    };
    return { champ, augs, without: run([]), with: run(augs) };
  });
  writeFileSync(process.argv[3], JSON.stringify(out, null, 1));
};
main();
