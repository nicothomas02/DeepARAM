// In-game fair test of engine rules on the archived games (research/weights, Nico 2026-11-30: fit the weights to real
// matches). The default card can't judge rules that act on held augments, so this replays each archived player's
// build: after each finished item k (1-4), with the augments they held (the first k+1, Mayhem's picks come about once
// per item), the engine plans the rest; the player "followed" when their actual next finished item is the plan's next
// one. Within champion x k cells, followers' win rate minus everyone else's (weighted like core_test's fair test), with
// every rule on and then with each listed rule off: a rule earns its place when the on version's followers win more.
// Correlational (the house rule): followers are players who happened to buy what the plan says.
//   cd web && npx vite-node --config vitest.config.ts ../research/weights/ingame_fair.ts PLAYERS TEAMS out.json [rule,rule]
import { readFileSync, writeFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { plan, itemId, RULES } from "@/lib/engine/build-engine";
import championIds from "@/data/champion-ids.json";

type Row = { game: number; champion_id: number; win: boolean; side: number; augments: number[]; items_in_order?: number[] };
type Team = { game: number; champions: number[]; win: boolean };
const main = async () => {
  const [, , playersPath, teamsPath, outPath, list] = process.argv;
  const rows = (JSON.parse(readFileSync(playersPath, "utf8")) as Row[]).filter((r) => (r.items_in_order?.length ?? 0) >= 2);
  const teams = JSON.parse(readFileSync(teamsPath, "utf8")) as Team[];
  const byGame = new Map<number, Team[]>();
  for (const t of teams) byGame.set(t.game, [...(byGame.get(t.game) ?? []), t]);
  const alias = new Map(Object.entries(championIds as Record<string, number>).map(([a, id]) => [id, a]));
  const champs = (await overlayGET().json()).champions as { id: string }[];
  const byAlias = new Map(champs.map((c) => [c.id, c]));
  const kinds = await kindsGET().json(), picks = await picksGET().json(), fit = await fitGET().json();
  const rules = RULES as Record<string, { on: boolean }>;
  const states: { game: number; c: unknown; champ: string; items: number[]; taken: number[]; enemies: string[]; next: number; win: boolean; k: number }[] = [];
  for (const r of rows) {
    const a = alias.get(r.champion_id);
    const c = a && byAlias.get(a);
    if (!c) continue;
    const mine = (byGame.get(r.game) ?? []).find((t) => t.champions.includes(r.champion_id) && t.win === r.win);
    const enemies = (byGame.get(r.game) ?? []).filter((t) => t !== mine).flatMap((t) => t.champions).map((id) => alias.get(id)).filter((x): x is string => !!x);
    const items = r.items_in_order!;
    for (let k = 1; k < Math.min(items.length, 5); k++)
      states.push({ game: r.game, c, champ: a!, items: items.slice(0, k), taken: r.augments.slice(0, k + 1), enemies, next: items[k] % 10000, win: r.win, k });
  }
  const follow = () => states.map((s) => {
    const p = plan({ champ: s.c, kinds, picks, fit, game: { champ: s.champ, items: s.items, enemies: s.enemies.map((e) => ({ champ: e, items: [] })) }, taken: s.taken } as never);
    const owned = new Set(s.items.map((i) => i % 10000));
    const nxt = p.path.map((x: { icon: string | null }) => itemId(x.icon)).find((i: number) => !owned.has(i % 10000) && (kinds.recipes[String(i)]?.[1] ?? 0) >= 2000 && !kinds.boots.includes(i));
    return nxt === s.next;
  });
  const fair = (f: boolean[]) => {
    const cells = new Map<string, [number[], number[]]>();
    states.forEach((s, i) => { const key = `${s.champ} ${s.k}`; const c = cells.get(key) ?? [[], []]; c[f[i] ? 1 : 0].push(s.win ? 1 : 0); cells.set(key, c); });
    let num = 0, den = 0;
    for (const [a, b] of cells.values()) if (a.length && b.length) {
      const w = (a.length * b.length) / (a.length + b.length);
      num += w * (b.reduce((x, y) => x + y, 0) / b.length - a.reduce((x, y) => x + y, 0) / a.length); den += w;
    }
    return { pp: Math.round((1000 * num) / (den || 1)) / 10, follow: Math.round((1000 * f.filter(Boolean).length) / f.length) / 10 };
  };
  const base = follow();
  const out: Record<string, unknown> = { states: states.length, all_on: fair(base) };
  // Per-state vectors (for a bootstrap by game outside this script): cell, game, win, and who followed per variant.
  const vec: Record<string, unknown> = { cell: states.map((s) => `${s.champ} ${s.k}`), game: states.map((s) => s.game), win: states.map((s) => (s.win ? 1 : 0)), all_on: base.map(Number) };
  console.log("all on", out.all_on);
  for (const name of (list ?? "").split(",").filter(Boolean)) {
    rules[name].on = false;
    const f = follow();
    rules[name].on = true;
    const changed = f.filter((x, i) => x !== base[i]).length;
    out[name] = { ...fair(f), states_whose_follow_changed: changed };
    vec[name] = f.map(Number);
    console.log(name, out[name]);
  }
  writeFileSync(outPath, JSON.stringify(out, null, 1));
  if (process.env.VEC) writeFileSync(process.env.VEC, JSON.stringify(vec));
};
main();
