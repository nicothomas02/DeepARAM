// How often each blanket or counter rule changes the in-game plan on archived games (Nico 2026-12-10: "What other
// blanket rules are there?"). Replays every archived player after each finished item k (1-4) with their first k+1
// augments and the enemy champions (no enemy items: the archive has end-of-game items only, so item-based triggers
// such as shield or sustain items undercount; enemies get their own first k finished items and k+1 augments, and
// everyone a level of 6 + 3k, a rough Mayhem pace), as research/weights/ingame_fair.ts does; then switches each listed rule
// off and counts states whose path (unbought items) or next item changes, plus the fair test (followers' win rate
// minus others', within champion x k).
//   cd web && npx vite-node --config vitest.config.ts ../research/rule-audit/blanket_reach.ts PLAYERS TEAMS out.json rule,rule
import { readFileSync, writeFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { plan, itemId, RULES } from "@/lib/engine/build-engine";
import championIds from "@/data/champion-ids.json";

type Row = { game: number; champion_id: number; win: boolean; augments: number[]; items_in_order?: number[] };
type Team = { game: number; champions: number[]; win: boolean };
const main = async () => {
  const [, , playersPath, teamsPath, outPath, list] = process.argv;
  const rows = (JSON.parse(readFileSync(playersPath, "utf8")) as Row[]).filter((r) => (r.items_in_order?.length ?? 0) >= 2);
  const teams = JSON.parse(readFileSync(teamsPath, "utf8")) as Team[];
  const byGame = new Map<number, Team[]>();
  for (const t of teams) byGame.set(t.game, [...(byGame.get(t.game) ?? []), t]);
  const byPlayer = new Map((JSON.parse(readFileSync(playersPath, "utf8")) as Row[]).map((r) => [`${r.game} ${r.champion_id}`, r]));
  const alias = new Map(Object.entries(championIds as Record<string, number>).map(([a, id]) => [id, a]));
  const champs = (await overlayGET().json()).champions as { id: string }[];
  const byAlias = new Map(champs.map((c) => [c.id, c]));
  const kinds = await kindsGET().json(), picks = await picksGET().json(), fit = await fitGET().json();
  const rules = RULES as Record<string, { on: boolean }>;
  const states: { c: unknown; champ: string; items: number[]; taken: number[]; enemies: { champ: string; items: number[]; level: number; augments: number[] }[]; next: number; win: boolean; k: number }[] = [];
  for (const r of rows) {
    const a = alias.get(r.champion_id);
    const c = a && byAlias.get(a);
    if (!c) continue;
    const mine = (byGame.get(r.game) ?? []).find((t) => t.champions.includes(r.champion_id) && t.win === r.win);
    const foes = (byGame.get(r.game) ?? []).filter((t) => t !== mine).flatMap((t) => t.champions);
    const foeRows = foes.map((id) => byPlayer.get(`${r.game} ${id}`)).filter((x): x is Row => !!x && !!alias.get(x.champion_id));
    const items = r.items_in_order!;
    for (let k = 1; k < Math.min(items.length, 5); k++)
      states.push({ c, champ: a!, items: items.slice(0, k), taken: r.augments.slice(0, k + 1), next: items[k] % 10000, win: r.win, k,
        enemies: foeRows.map((e) => ({ champ: alias.get(e.champion_id)!, items: (e.items_in_order ?? []).slice(0, k), level: 6 + 3 * k, augments: e.augments.slice(0, k + 1) })) });
  }
  const run = () => states.map((s) => {
    const p = plan({ champ: s.c, kinds, picks, fit, game: { champ: s.champ, items: s.items, level: 6 + 3 * s.k, enemies: s.enemies }, taken: s.taken } as never);
    const owned = new Set(s.items.map((i) => i % 10000));
    const rest = p.path.map((x: { icon: string | null }) => itemId(x.icon) % 10000).filter((i: number) => !owned.has(i));
    const nxt = rest.find((i: number) => (kinds.recipes[String(i)]?.[1] ?? 0) >= 2000 && !kinds.boots.includes(i));
    return { path: rest.join(","), follow: nxt === s.next, next: nxt };
  });
  const fair = (f: boolean[]) => {
    const cells = new Map<string, [number[], number[]]>();
    states.forEach((s, i) => { const key = `${s.champ} ${s.k}`; const c = cells.get(key) ?? [[], []]; c[f[i] ? 1 : 0].push(s.win ? 1 : 0); cells.set(key, c); });
    let num = 0, den = 0;
    for (const [a, b] of cells.values()) if (a.length && b.length) {
      const w = (a.length * b.length) / (a.length + b.length);
      num += w * (b.reduce((x, y) => x + y, 0) / b.length - a.reduce((x, y) => x + y, 0) / a.length); den += w;
    }
    return Math.round((1000 * num) / (den || 1)) / 10;
  };
  const base = run();
  const out: Record<string, unknown> = { states: states.length, players: rows.length, all_on_fair_pp: fair(base.map((x) => x.follow)) };
  console.log(out);
  for (const name of (list ?? "").split(",").filter(Boolean)) {
    rules[name].on = false;
    const f = run();
    rules[name].on = true;
    const champs = new Set<string>();
    let path = 0, next = 0;
    f.forEach((x, i) => { if (x.path !== base[i].path) { path++; champs.add(states[i].champ); } if (x.next !== base[i].next) next++; });
    out[name] = { path_changed: path, next_changed: next, champions: champs.size, fair_pp_off: fair(f.map((x) => x.follow)) };
    console.log(name, out[name]);
    writeFileSync(outPath, JSON.stringify(out, null, 1));
  }
};
main();
