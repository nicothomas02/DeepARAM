// Writes every champion's page card as the champion page builds it: the card core (core[0], with its card slot swaps),
// its 5th/6th picks, the card's Recommended core and their DeepScores. The weekly card slot swap re-check
// (research/card-slots/recheck_swaps.py) reads the card before swaps from it, and compares the cards before and after.
// Usage: vite-node --config vitest.config.ts scripts/dump-cards.ts <out.json> [swaps.json | none]
//   swaps.json: use these card slot swaps instead of web/src/data/card-slot-swaps.json; none: no swaps (the card before swaps)
import { readFileSync, writeFileSync } from "node:fs";
import { championPage } from "../src/lib/champion-page";
import cardSlotSwaps from "../src/data/card-slot-swaps.json";
import championNames from "../src/data/champion-names.json";
import championIds from "../src/data/champion-ids.json";

const [out, swaps] = process.argv.slice(2);
if (!out) throw new Error("usage: dump-cards.ts <out.json> [swaps.json | none]");
// champion-page.ts reads this same object, so replacing its entries changes the swaps the page applies
const live = (cardSlotSwaps as { champions: Record<string, Record<string, number>> }).champions;
if (swaps) {
  const next = swaps === "none" ? {} : (JSON.parse(readFileSync(swaps, "utf8")) as { champions: Record<string, Record<string, number>> }).champions;
  for (const k of Object.keys(live)) delete live[k];
  Object.assign(live, next);
}

type Row = { items: number[]; boots?: number | null; deepScore?: number | null };
const row = (r: Row | undefined | null) => (r ? { items: r.items, deepScore: r.deepScore ?? null } : null);
const champions: Record<string, unknown> = {};
for (const alias of Object.keys(championNames as Record<string, string>)) {
  const p = championPage(alias);
  const c = p?.core?.[0];
  if (!p || !c) continue;
  const full = ((c as { full?: Row[] }).full ?? []).map((r) => r.items[0]);
  champions[alias] = { id: (championIds as Record<string, number>)[alias], card: [...c.items, ...full], core: row(c), full, recommended: row(p.recommended?.core) };
}
writeFileSync(out, JSON.stringify({ about: "Each champion's page card (web/scripts/dump-cards.ts).", swaps: swaps ?? "web/src/data/card-slot-swaps.json", champions }, null, 1));
console.log(`dump-cards: ${Object.keys(champions).length} champions -> ${out}`);
