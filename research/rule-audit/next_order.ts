// What changes if the apps' "Next item, best first" list is ordered by score instead of the site's order (Nico
// 2026-12-10: "Would prefer score order. Jumping around is indicative of adapting to game conditions"). Replays the
// archive like blanket_reach.ts (after each finished item k = 1-4) and builds the companion's candidate list
// (apps/desktop/ui/companion.html: engine next, nextAlts, lit situational pointers, passed item breakpoints, then the
// champion's later items), once in today's order and once sorted by each item's DeepScore on the champion. Writes one
// JSON line per state: champ, k, win, the player's real next legendary, both lists with scores, and the engine next
// with each listed rule switched off (for the rule-by-rule real-games comparison in next_order.py).
//   SHARD=i/n splits the players.
//   cd web && npx vite-node --config vitest.config.ts ../research/rule-audit/next_order.ts PLAYERS TEAMS out.jsonl [rule,rule]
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
type Named = { icon: string | null; name?: string } | null | undefined;
const main = async () => {
  const [, , playersPath, teamsPath, outPath, list] = process.argv;
  const all = JSON.parse(readFileSync(playersPath, "utf8")) as Row[];
  const [shard, shards] = (process.env.SHARD ?? "0/1").split("/").map(Number);
  const rows = all.filter((r) => (r.items_in_order?.length ?? 0) >= 2).filter((_, i) => i % shards === shard);
  const teams = JSON.parse(readFileSync(teamsPath, "utf8")) as Team[];
  const byGame = new Map<number, Team[]>();
  for (const t of teams) byGame.set(t.game, [...(byGame.get(t.game) ?? []), t]);
  const byPlayer = new Map(all.map((r) => [`${r.game} ${r.champion_id}`, r]));
  const alias = new Map(Object.entries(championIds as Record<string, number>).map(([a, id]) => [id, a]));
  const champs = (await overlayGET().json()).champions as { id: string; later?: Named[] }[];
  const byAlias = new Map(champs.map((c) => [c.id, c]));
  const kinds = await kindsGET().json(), picks = await picksGET().json(), fit = await fitGET().json();
  const rules = RULES as Record<string, { on: boolean }>;
  const scoreOf = new Map<string, Map<number, number>>();
  const scores = (a: string) => {
    if (!scoreOf.has(a)) {
      const p = championPage(a);
      scoreOf.set(a, new Map((p?.items ?? []).flatMap((r) => (r.items.length === 1 && typeof r.deepScore === "number" ? [[r.items[0] % 10000, r.deepScore] as [number, number]] : []))));
    }
    return scoreOf.get(a)!;
  };
  const ruleNames = (list ?? "").split(",").filter(Boolean);
  writeFileSync(outPath, "");
  for (const r of rows) {
    const a = alias.get(r.champion_id);
    const c = a && byAlias.get(a);
    if (!c) continue;
    const mine = (byGame.get(r.game) ?? []).find((t) => t.champions.includes(r.champion_id) && t.win === r.win);
    const foes = (byGame.get(r.game) ?? []).filter((t) => t !== mine).flatMap((t) => t.champions);
    const foeRows = foes.map((id) => byPlayer.get(`${r.game} ${id}`)).filter((x): x is Row => !!x && !!alias.get(x.champion_id));
    const items = r.items_in_order!;
    const sc = scores(a!);
    for (let k = 1; k < Math.min(items.length, 5); k++) {
      const game = { champ: a, items: items.slice(0, k), level: 6 + 3 * k,
        enemies: foeRows.map((e) => ({ champ: alias.get(e.champion_id)!, items: (e.items_in_order ?? []).slice(0, k), level: 6 + 3 * k, augments: e.augments.slice(0, k + 1) })) };
      const taken = r.augments.slice(0, k + 1);
      const run = () => plan({ champ: c, kinds, picks, fit, game, taken } as never);
      const p = run();
      const owned = new Set(game.items.map((i) => i % 10000));
      const legend = (i: number) => (kinds.recipes[String(i)]?.[1] ?? 0) >= 2000 && !kinds.boots.includes(i);
      const pathIds = new Set(p.path.map((x: Named) => itemId(x?.icon ?? null) % 10000));
      const engineNext = (q: typeof p) => q.path.map((x: Named) => itemId(x?.icon ?? null) % 10000).find((i: number) => !owned.has(i) && legend(i));
      // the companion's candidate list, in its order (addOpt: no duplicates, never owned, never on the path after #1)
      const opts: number[] = [];
      const add = (x: Named) => {
        if (!x?.icon || opts.length >= 6) return;
        const id = itemId(x.icon) % 10000;
        if (!legend(id) || opts.includes(id)) return;
        if (opts.length && (pathIds.has(id) || owned.has(id))) return;
        opts.push(id);
      };
      const nx = engineNext(p);
      if (nx === undefined) continue;
      add({ icon: `${nx}.png` });
      for (const x of p.nextAlts ?? []) add(x);
      for (const x of p.pointers ?? []) add(x.item);
      for (const b of p.breakpoints ?? []) if (b.passed && b.kind === "item") add({ icon: `${b.id % 10000}.png` });
      for (const x of c.later ?? []) add(x);
      const lit = new Set<number>([...(p.pointers ?? []).map((x: { item: Named }) => itemId(x.item?.icon ?? null) % 10000), ...(p.breakpoints ?? []).filter((b: { passed: boolean; kind: string }) => b.passed && b.kind === "item").map((b: { id: number }) => b.id % 10000)]);
      const off: Record<string, number | null> = {};
      for (const name of ruleNames) { rules[name].on = false; off[name] = engineNext(run()) ?? null; rules[name].on = true; }
      appendFileSync(outPath, JSON.stringify({ game: r.game, taken, champ: a, k, win: r.win, owned: game.items.map((i) => i % 10000), real: items[k] % 10000, next: nx, site: opts, sc: opts.map((i) => sc.get(i) ?? null), lit: opts.filter((i) => lit.has(i)), off }) + "\n");
    }
  }
};
main();
