// Engine paths for converter style switches (converter_flips.py): for each champion and converter (ADAPt 1205,
// escAPADe 1206), the path holding the converter with the current converter-flips table, and with every switch of that
// converter blocked. cd web && npx vite-node --config vitest.config.ts ../research/augment-interactions/flip_plans.ts <table.json> <out.json>
import { readFileSync, writeFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { plan, itemId, CONVERTER_FLIPS, STYLE_NAMES } from "@/lib/engine/build-engine";
const main = async () => {
  const champs = (await overlayGET().json()).champions, kinds = await kindsGET().json(), picks = await picksGET().json();
  const table = JSON.parse(readFileSync(process.argv[2], "utf8")) as Record<string, Record<string, Record<string, number[]>>>;
  // switched.style is the display name; the table is keyed by the engine's style key (AP -> ap, AD -> fighter)
  const styleKey = (s: string) => Object.entries(STYLE_NAMES).find(([, v]) => v === s)?.[0] ?? s;
  const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const set = (t: Record<string, Record<string, Record<string, number[]>>>) => {
    for (const k of Object.keys(CONVERTER_FLIPS)) delete CONVERTER_FLIPS[k];
    Object.assign(CONVERTER_FLIPS, t);
  };
  const out: unknown[] = [];
  for (const c of champs) {
    for (const a of [1205, 1206]) {
      const run = () => {
        const p = plan({ champ: c, kinds, picks, fit: null, game: { champ: c.id, items: [] }, taken: [a] });
        return { path: p.path.map((x: { icon: string | null }) => itemId(x.icon)), switched: p.switched ? { style: styleKey(p.switched.style), label: p.switched.style, because: p.switched.because } : null };
      };
      set(table);
      const now = run();
      const blockAll = new Proxy({}, { get: () => [-999, 0] });
      set({ ...table, [String(a)]: { ...(table[String(a)] ?? {}), [key(c.id)]: blockAll as unknown as Record<string, number[]> } });
      const blocked = run();
      out.push({ champ: c.id, key: key(c.id), aug: a, now, blocked });
    }
  }
  set(table);
  writeFileSync(process.argv[3], JSON.stringify(out));
};
main();
