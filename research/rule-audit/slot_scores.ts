// Per champion: its card's 3-item cores (items, DeepScore, games) and each core's later-slot rows (slot 4-6: item,
// DeepScore), for a slot-aware next-item score (next_order.py). One JSON object keyed by champion alias.
//   cd web && npx vite-node --config vitest.config.ts ../research/rule-audit/slot_scores.ts out.json
import { writeFileSync } from "node:fs";
import { championPage } from "@/lib/champion-page";
import championIds from "@/data/champion-ids.json";
const out: Record<string, unknown> = {};
for (const a of Object.keys(championIds)) {
  const p = championPage(a);
  if (!p) continue;
  out[a] = {
    items: Object.fromEntries(p.items.flatMap((r) => (r.items.length === 1 && typeof r.deepScore === "number" ? [[r.items[0] % 10000, [r.deepScore, r.games ?? null]]] : []))),
    cores: p.core.map((c) => ({ items: c.items.map((i) => i % 10000), ds: c.deepScore ?? null, games: c.games ?? null,
      slots: (c.slots ?? []).map((s) => ({ slot: s.slot, items: s.items.map((r) => [r.items[0] % 10000, r.deepScore ?? null, r.games ?? null]) })) })),
  };
}
writeFileSync(process.argv[2], JSON.stringify(out));
