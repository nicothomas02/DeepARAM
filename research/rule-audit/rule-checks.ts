// Standing-rule checks over every champion's live card (site and apps read the same card, dump-cards.ts):
// situational floor (1,000 games), unique groups, crit cut (3% of the champion's styled buys), and which card
// pieces come from other champions' data (all-champion fallbacks). Writes JSON to argv[2].
//   cd web && npx vite-node --config vitest.config.ts ../research/rule-audit/rule-checks.ts out.json
import { writeFileSync } from "node:fs";
import { championPage } from "../../web/src/lib/champion-page";
import { champList } from "../../web/src/lib/champions";
import { buildOrder, gamesOf, MIN_GAMES } from "../../web/src/lib/card-score";
import { clashWith } from "../../web/src/lib/item-limits";
import { itemRoles, itemTier } from "../../web/src/lib/items";
import { readRepoJson } from "../../web/src/lib/repo-data";
import championIds from "../../web/src/data/champion-ids.json";

const slots = readRepoJson<{ all: Record<string, number[]>; champions: Record<string, Record<string, number[]>> }>("data/estimates/item_slots.json");
const bootsSlots = readRepoJson<{ champions: Record<string, [number | null, number]> }>("data/estimates/boots_slot.json");
const out: Record<string, unknown>[] = [];
for (const { id: alias } of champList()) {
  const p = championPage(alias);
  if (!p) continue;
  const cid = String((championIds as Record<string, number>)[alias]);
  const main = p.builds.length > 1 ? p.builds[0] : null;
  const core = main ? main.core : p.core[0];
  if (!core) continue;
  const path = [...buildOrder(core), ...(core.full ?? []).map((r) => r.items[0])];
  const situ = (main ? main.situational : p.situational).map((s) => s.options[0]).filter(Boolean);
  const games = new Map(p.items.map((r) => [r.items[0] % 10000, gamesOf(r)]));
  const underFloor = situ.filter((r) => (gamesOf(r) ?? -1) < MIN_GAMES).map((r) => ({ item: r.items[0], games: gamesOf(r) ?? null }));
  const clashes: number[][] = [];
  path.forEach((i, k) => { const c = clashWith(i, path.slice(0, k)); if (c !== undefined) clashes.push([i, c]); });
  const situClash = situ.map((r) => r.items[0]).filter((i) => clashWith(i, path) !== undefined && !path.includes(i));
  const crit = path.filter((i) => itemRoles(i).includes("crit"));
  // Later-slot items placed by the all-champion split rather than this champion's own buys (fewer than 10 own buys).
  const own = slots?.champions[cid] ?? {};
  const borrowedSlots = path.filter((i) => itemTier(i) === "legendary").filter((i) => {
    const n = (own[String(i % 10000)] ?? []).reduce((t, x) => t + x, 0);
    return n < 10;
  });
  const bs = bootsSlots?.champions[cid];
  out.push({
    alias, path, style: main?.style ?? null,
    pathGamesUnder1000: path.filter((i) => itemTier(i) === "legendary" && (games.get(i % 10000) ?? 0) < MIN_GAMES),
    situUnderFloor: underFloor, clashes, situClash,
    critItems: crit, critShare: p.critShare, styleCrit: p.styleShare.crit,
    borrowedSlots, ownBootsBuyers: bs ? bs[1] : 0, bootsFromAll: !bs || bs[0] === null || bs[1] < 20,
    startEstimated: !!(main ? main.start : p.cardStart) && (main ? main.start : p.cardStart)!.pickRate === 0,
  });
}
writeFileSync(process.argv[2] ?? "rule-checks.json", JSON.stringify(out));
const n = (f: (r: Record<string, unknown>) => boolean) => out.filter(f).length;
console.log(JSON.stringify({
  champions: out.length,
  situationalUnderFloor: n((r) => (r.situUnderFloor as unknown[]).length > 0),
  pathLegendaryUnder1000Games: n((r) => (r.pathGamesUnder1000 as unknown[]).length > 0),
  pathClashes: n((r) => (r.clashes as unknown[]).length > 0),
  situationalClashWithPath: n((r) => (r.situClash as unknown[]).length > 0),
  critOnPathUnder3pct: n((r) => (r.critItems as unknown[]).length > 0 && (r.styleCrit as number) < 0.03),
  pathItemsPlacedByAllChampionSlots: n((r) => (r.borrowedSlots as unknown[]).length > 0),
  bootsSlotFromAllChampions: n((r) => r.bootsFromAll === true),
  startFromAllChampionFirstItemData: n((r) => r.startEstimated === true),
}, null, 1));
