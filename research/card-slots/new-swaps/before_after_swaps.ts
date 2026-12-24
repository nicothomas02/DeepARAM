// Before/after check (Nico 2026-12-11 "some of today's changes might've went backwards"): replays the archive like
// next_order.ts (after each finished legendary k = 1-4) and writes the engine's next legendary per state, with the
// player's real next legendary and the result, for one checkout. Run on two checkouts and compare (before_after.py).
//   cd web && npx vite-node --config vitest.config.ts before_after.ts PLAYERS TEAMS out.jsonl
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { plan, itemId } from "@/lib/engine/build-engine";
import championIds from "@/data/champion-ids.json";
type Row = { game: number; champion_id: number; win: boolean; augments: number[]; items_in_order?: number[] };
type Team = { game: number; champions: number[]; win: boolean };
const main = async () => {
  const [, , playersPath, teamsPath, outPath] = process.argv;
  const all = JSON.parse(readFileSync(playersPath, "utf8")) as Row[];
  const only = new Set((process.env.SCORE_CHAMPS ?? "").split(",").filter(Boolean).map(Number));
  const rows = all.filter((r) => (r.items_in_order?.length ?? 0) >= 2 && !(r as { owner?: boolean }).owner && (!only.size || only.has(r.champion_id)));
  const teams = JSON.parse(readFileSync(teamsPath, "utf8")) as Team[];
  const byGame = new Map<number, Team[]>();
  for (const t of teams) byGame.set(t.game, [...(byGame.get(t.game) ?? []), t]);
  const byPlayer = new Map(all.map((r) => [`${r.game} ${r.champion_id}`, r]));
  const alias = new Map(Object.entries(championIds as Record<string, number>).map(([a, id]) => [id, a]));
  const champs = (await overlayGET().json()).champions as { id: string }[];
  const byAlias = new Map(champs.map((c) => [c.id, c]));
  const kinds = await kindsGET().json() as { boots: number[]; recipes: Record<string, [string, number]> }, picks = await picksGET().json(), fit = await fitGET().json();
  const legend = (i: number) => (kinds.recipes[String(i)]?.[1] ?? 0) >= 2000 && !kinds.boots.includes(i);
  writeFileSync(outPath, "");
  let n = 0;
  for (const r of rows) {
    const a = alias.get(r.champion_id); const c = a && byAlias.get(a);
    if (!c) continue;
    const mine = (byGame.get(r.game) ?? []).find((t) => t.champions.includes(r.champion_id) && t.win === r.win);
    const foes = (byGame.get(r.game) ?? []).filter((t) => t !== mine).flatMap((t) => t.champions);
    const foeRows = foes.map((id) => byPlayer.get(`${r.game} ${id}`)).filter((x): x is Row => !!x && !!alias.get(x.champion_id));
    const leg = r.items_in_order!.map((i) => i % 10000).filter(legend);
    for (let k = 0; k < Math.min(leg.length, 5); k++) {
      const game = { champ: a, items: leg.slice(0, k), level: 6 + 3 * k,
        enemies: foeRows.map((e) => ({ champ: alias.get(e.champion_id)!, items: (e.items_in_order ?? []).slice(0, k), level: 6 + 3 * k, augments: e.augments.slice(0, k + 1) })) };
      let nx: number | null = null;
      try {
        const p = plan({ champ: c, kinds, picks, fit, game, taken: r.augments.slice(0, k + 1) } as never) as { next: { icon: string | null }[]; path: { icon: string | null }[] };
        const owned = new Set(leg.slice(0, k));
        nx = [...p.next, ...p.path].map((x) => itemId(x.icon)).map((i) => (i ?? 0) % 10000).find((i) => legend(i) && !owned.has(i)) ?? null;
      } catch { nx = null; }
      appendFileSync(outPath, JSON.stringify({ g: r.game, c: r.champion_id, k, win: r.win, real: leg[k], next: nx }) + "\n");
    }
    if (++n % 500 === 0) console.error(n);
  }
};
main();
