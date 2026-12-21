import "server-only";
import championIds from "@/data/champion-ids.json";
import championNames from "@/data/champion-names.json";
import { readRepoJson } from "./repo-data";

// Champions whose augment pool changed between two patches: at least POOL_CHANGE_SHARE of their augment picks on the
// earlier patch went to augments that are gone from the later one (Yunara and Critical Missile, 16.21). Their
// "{live}+" numbers keep the live patch alone (lib/tiers.ts plusRows): research/pool-change/pool_change.py,
// 2026-11-27, 166 champion-patch pairs lost 5%+ of their picks; pooling them erred 1.17 pt at 3,000 live games vs
// 0.72 pt for the live patch alone (0.76 vs 0.39 at 10,000). Below about 1,000 live games pooling still helped.
export const POOL_CHANGE_SHARE = 0.05;

type Table = Record<string, Record<string, [number, number]>>;
const ALIAS = Object.fromEntries(Object.entries(championIds as Record<string, number>).map(([a, id]) => [String(id), a]));
const load = (patch: string) => readRepoJson<Table>(`data/aramhex/patches/${patch}/augments.json`);

// Champions the live patch's ARAM: Mayhem notes changed (damage dealt/taken and Mayhem-only kit changes) keep the live
// patch alone too (Nico chose 2026-11-27, research/decay): their win rate moved 3.4 pts between patches vs 1.0 for
// the rest, and the reset halved their day-1 error (1,000 live games: 2.37 -> 1.22 pts; 10,000: 0.56 -> 0.40).
// Changes in the main (Summoner's Rift) champion notes moved Mayhem win rates no more than untouched champions, so
// they don't count. data/official/patch_notes.json is matched by display name.
type Notes = { patches?: { gameVersion: string; champions?: { name: string }[] }[] };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const BY_NAME = new Map(Object.entries(championNames as Record<string, string>).map(([alias, name]) => [norm(name), alias]));

export function mayhemChanged(live: string): string[] {
  const entry = readRepoJson<Notes>("data/official/patch_notes.json")?.patches?.find((p) => p.gameVersion === live);
  return (entry?.champions ?? []).flatMap((c) => {
    const alias = BY_NAME.get(norm(c.name));
    return alias ? [alias] : [];
  });
}

export function poolChanged(before: string, live: string): string[] {
  return [...new Set([...augmentPoolChanged(before, live), ...mayhemChanged(live)])];
}

function augmentPoolChanged(before: string, live: string): string[] {
  const a = load(before);
  const b = load(live);
  if (!a || !b) return [];
  const pool = new Set(Object.values(b).flatMap((c) => Object.entries(c).flatMap(([id, [g]]) => (g >= 100 ? [id] : []))));
  return Object.entries(a).flatMap(([cid, rows]) => {
    const tot = Object.values(rows).reduce((s, [g]) => s + g, 0);
    const lost = Object.entries(rows).reduce((s, [id, [g]]) => s + (pool.has(id) ? 0 : g), 0);
    return tot && ALIAS[cid] && lost / tot >= POOL_CHANGE_SHARE ? [ALIAS[cid]] : [];
  });
}

// Each champion's augment pool, as seen in its games: Riot offers every champion only part of the augments (about 145
// of 238 on 16.24) and the rest never show up. An augment is in a champion's pool when it gets at least POOL_SHARE of
// the champion's augment picks: on 16.24 the shares split cleanly at 1e-5 (14,385 champion-augment rows at 1e-3..1e-2
// and 3,374 at 1e-4..1e-3, against 7 between 1e-5.5 and 1e-4.5; the 1,600-odd below are one- or two-pick strays out of
// a million or more picks, research 2026-12-21 in thread "Add augment pool tracker and Myth or Real"). Champions with
// fewer than POOL_MIN_PICKS picks on a patch are left out, and a cut needs the earlier share to expect POOL_MIN_EXPECTED
// picks on the later patch, so a thin first day can't fake one.
export const POOL_SHARE = 1e-5;
export const POOL_MIN_PICKS = 200_000;
export const POOL_MIN_EXPECTED = 20;

type Pool = { total: number; share: Map<string, number> };
const pools = new Map<string, Map<string, Pool> | null>();
function poolsOf(patch: string): Map<string, Pool> | null {
  if (pools.has(patch)) return pools.get(patch)!;
  const t = load(patch);
  const out = t
    ? new Map(
        Object.entries(t).flatMap(([cid, rows]) => {
          const total = Object.values(rows).reduce((s, [g]) => s + g, 0);
          if (!ALIAS[cid] || total < POOL_MIN_PICKS) return [];
          const share = new Map(Object.entries(rows).flatMap(([id, [g]]) => (g / total >= POOL_SHARE ? [[id, g / total] as const] : [])));
          return [[ALIAS[cid], { total, share }] as const];
        }),
      )
    : null;
  pools.set(patch, out);
  return out;
}
const offeredAnywhere = (p: Map<string, Pool>) => new Set([...p.values()].flatMap((c) => [...c.share.keys()]));

export type PoolMove = { id: string; cut: string[]; back: string[] };
// Augments still in the game on both patches that left some champions' pools (cut) or came back to them (back).
// Augments added to or removed from the whole game are the recap's own lists, so they are left out here.
export function poolMoves(before: string, live: string): PoolMove[] {
  const a = poolsOf(before);
  const b = poolsOf(live);
  if (!a || !b) return [];
  const inA = offeredAnywhere(a);
  const inB = offeredAnywhere(b);
  const moves = new Map<string, PoolMove>();
  const move = (id: string) => moves.get(id) ?? moves.set(id, { id, cut: [], back: [] }).get(id)!;
  for (const [champ, pa] of a) {
    const pb = b.get(champ);
    if (!pb) continue;
    for (const [id, s] of pa.share) if (inB.has(id) && !pb.share.has(id) && s * pb.total >= POOL_MIN_EXPECTED) move(id).cut.push(champ);
    for (const [id, s] of pb.share) if (inA.has(id) && !pa.share.has(id) && s * pa.total >= POOL_MIN_EXPECTED) move(id).back.push(champ);
  }
  return [...moves.values()]
    .map((m) => ({ ...m, cut: m.cut.sort(), back: m.back.sort() }))
    .sort((x, y) => y.cut.length + y.back.length - (x.cut.length + x.back.length) || x.id.localeCompare(y.id));
}

// Which champions an augment is offered to on a patch (the augment page's "Not offered to"). null when the patch has no
// table or the augment is in no pool there.
export function augmentPool(id: string, patch: string): { offered: string[]; notOffered: string[] } | null {
  const p = poolsOf(patch);
  if (!p) return null;
  const offered: string[] = [];
  const notOffered: string[] = [];
  for (const [champ, c] of p) (c.share.has(id) ? offered : notOffered).push(champ);
  return offered.length ? { offered: offered.sort(), notOffered: notOffered.sort() } : null;
}

// The newest patch with an augment table (the live patch, or its carried copy on patch day).
export const latestPoolPatch = () => readRepoJson<{ latest?: string }>("data/aramhex/patches/index.json")?.latest ?? null;

// Augments switched off for every champion (offered somewhere on `before`, nowhere on `live`) or switched back on
// (the other way round). Players track these silent changes by hand (12 augments off at 26.21's launch, 8 back on
// 26.23). Augments the game files added or removed are the recap's own lists; the caller leaves those out.
export function globalMoves(before: string, live: string): { off: string[]; on: string[] } {
  const a = poolsOf(before);
  const b = poolsOf(live);
  if (!a || !b) return { off: [], on: [] };
  const inA = offeredAnywhere(a);
  const inB = offeredAnywhere(b);
  return { off: [...inA].filter((id) => !inB.has(id)).sort(), on: [...inB].filter((id) => !inA.has(id)).sort() };
}
