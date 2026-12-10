// Engine paths for role-substitute checks (Nico 12-10). Replays the archive like rule-audit/next_order.ts: before any
// item (k = 0, first augment) and after each finished item k = 1-4. One JSON line per state: champ, k, owned, path
// (legendaries in path order, owned ones included), next alternatives. Also writes each champion's site card path.
//   cd web && npx vite-node --config vitest.config.ts ../research/role-subs/paths.ts PLAYERS TEAMS out.jsonl card.json
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { plan, itemId, RULES } from "@/lib/engine/build-engine";
import { championPage } from "@/lib/champion-page";
import championIds from "@/data/champion-ids.json";

type Row = { game: number; champion_id: number; win: boolean; augments: number[]; items_in_order?: number[] };
type Team = { game: number; champions: number[]; win: boolean };
type Named = { icon: string | null } | null | undefined;
const main = async () => {
  const [, , playersPath, teamsPath, outPath, cardPath] = process.argv;
  const all = JSON.parse(readFileSync(playersPath, "utf8")) as Row[];
  const [shard, shards] = (process.env.SHARD ?? "0/1").split("/").map(Number);
  const rows = all.filter((_, i) => i % shards === shard);
  const teams = JSON.parse(readFileSync(teamsPath, "utf8")) as Team[];
  const byGame = new Map<number, Team[]>();
  for (const t of teams) byGame.set(t.game, [...(byGame.get(t.game) ?? []), t]);
  const byPlayer = new Map(all.map((r) => [`${r.game} ${r.champion_id}`, r]));
  const alias = new Map(Object.entries(championIds as Record<string, number>).map(([a, id]) => [id, a]));
  const champs = (await overlayGET().json()).champions as { id: string }[];
  const byAlias = new Map(champs.map((c) => [c.id, c]));
  const kinds = await kindsGET().json(), picks = await picksGET().json(), fit = await fitGET().json();
  const legend = (i: number) => (kinds.recipes[String(i)]?.[1] ?? 0) >= 2000 && !kinds.boots.includes(i);
  if (cardPath && shard === 0) {
    const card: Record<string, number[]> = {};
    for (const a of Object.keys(championIds)) {
      const p = championPage(a);
      if (!p || !p.core[0]) continue;
      const c = p.core[0] as { items: number[]; full?: { items: number[] }[] };
      card[a] = [...c.items, ...(c.full ?? []).map((r) => r.items[0])].map((i) => i % 10000).filter(legend);
    }
    writeFileSync(cardPath, JSON.stringify(card));
  }
  for (const r of (process.env.OFF ?? "").split(",").filter(Boolean)) (RULES as Record<string, { on: boolean }>)[r].on = false;
  writeFileSync(outPath, "");
  for (const r of rows) {
    const a = alias.get(r.champion_id);
    const c = a && byAlias.get(a);
    if (!c) continue;
    const mine = (byGame.get(r.game) ?? []).find((t) => t.champions.includes(r.champion_id) && t.win === r.win);
    const foes = (byGame.get(r.game) ?? []).filter((t) => t !== mine).flatMap((t) => t.champions);
    const foeRows = foes.map((id) => byPlayer.get(`${r.game} ${id}`)).filter((x): x is Row => !!x && !!alias.get(x.champion_id));
    const items = (r.items_in_order ?? []).filter((i) => legend(i % 10000));
    for (let k = 0; k <= Math.min(items.length, 4); k++) {
      const game = { champ: a, items: items.slice(0, k), level: k === 0 ? 3 : 6 + 3 * k,
        enemies: foeRows.map((e) => ({ champ: alias.get(e.champion_id)!, items: (e.items_in_order ?? []).slice(0, k), level: k === 0 ? 3 : 6 + 3 * k, augments: e.augments.slice(0, k + 1) })) };
      const taken = r.augments.slice(0, k + 1);
      let p;
      try { p = plan({ champ: c, kinds, picks, fit, game, taken } as never); } catch { continue; }
      const path = p.path.map((x: Named) => itemId(x?.icon ?? null) % 10000).filter((i: number) => legend(i));
      const alts = (p.nextAlts ?? []).map((x: Named) => itemId(x?.icon ?? null) % 10000).filter((i: number) => legend(i));
      appendFileSync(outPath, JSON.stringify({ game: r.game, champ: a, cid: r.champion_id, k, taken, owned: game.items.map((i) => i % 10000), path, alts, applied: (p as { applied?: string[] }).applied?.includes("rolePairs") ?? null }) + "\n");
    }
  }
};
main();
