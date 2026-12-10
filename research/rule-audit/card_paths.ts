import { writeFileSync } from "node:fs";
import { championPage } from "@/lib/champion-page";
import championIds from "@/data/champion-ids.json";
const out: Record<string, number[]> = {};
for (const a of Object.keys(championIds)) {
  const p = championPage(a);
  if (!p || !p.core[0]) continue;
  const c = p.core[0] as { items: number[]; full?: { items: number[] }[] };
  out[a] = [...c.items, ...(c.full ?? []).map((r) => r.items[0])].map((i) => i % 10000);
}
writeFileSync(process.argv[2], JSON.stringify(out));
