import "server-only";
import championIds from "@/data/champion-ids.json";
import { windowJson } from "./champion-page";
import { aramhexHistory, byDeepScore, mayLead, pooledRows, shrunkLifts } from "./aramhex-real";
import { grade, gradeAgainst } from "./deepscore";

// Pentakill tab (/tier-list?tab=pentakill): which ability each champion should Empower in a Pentakill game, one
// basic ability at the start and a second one (the ultimate allowed) at level 18. Since AramHex (2026-11-23) the picks
// come from real games: each Empower's games and wins on the champion (augments HEAVY Q, POWER W, THRASH E, DOOM R,
// data/aramhex/patches/<patch>/augments.json). A pick's score is its win rate above the champion's average in
// Pentakill games, shrunk by sample size (lib/aramhex-real.ts). AramHex counts Empowers held at game end, so a basic
// ability's games hold both start and level 18 picks; DOOM is only ever a level 18 pick, and games that reach level
// 18 run long, so DOOM is judged against how DOOM does on every champion. Correlated, not causal.

const SLOTS = { Q: "3170", W: "3171", E: "3172", R: "3173" } as const;
type Slot = keyof typeof SLOTS;
/** The second start pick is a close call only with at least this share of the most picked one's games. */
const MIN_SHARE = 0.25;

/** One Empower option: its ability, DeepScore (against every champion's pick at that point), games with it on the
 *  champion, share of the champion's games with an Empower of that kind, and whether it may lead (MIN_GAMES). */
export type EmpowerOption = { slot: string; name: string; icon: string; score: number; games: number; share: number; lead: boolean };

export type PentakillRow = {
  /** Champion id, as the tables and pages use it ("MonkeyKing"). */
  champion: string;
  start: string;
  level18: string;
  startName: string;
  level18Name: string;
  startIcon: string;
  level18Icon: string;
  /** DeepScore of the start pick, 0-100 against every champion's start pick. */
  startScore: number;
  /** DeepScore of the level 18 pick, against every champion's level 18 pick. */
  level18Score: number;
  /** Real Pentakill games on the champion (its basic-ability Empowers). */
  games: number;
  /** The second-best start pick, when it's within sampling noise of the first: either one works. */
  closeCall: string | null;
  /** Every basic ability's Empower as a start pick, in DeepScore order (the pick first). */
  startOptions: EmpowerOption[];
  /** Every Empower with games as a level 18 pick, the ultimate included, in DeepScore order. The pick is the best
   *  one other than the start pick; a view that starts with another ability leaves that one out. */
  level18Options: EmpowerOption[];
};

type Ability = { slot: string; name: string; icon?: string };

let cache: PentakillRow[] | null = null;

export function pentakill(): PentakillRow[] {
  return (cache ??= read());
}

// One champion's Empower picks for the apps (Nico 2026-12-11: the app ranks the Empower cards and says which to take
// at level 18): ability slot and DeepScore, best first, as on the Pentakill tab; level18 includes the ultimate.
type EmpowerPick = { slot: string; score: number };
let forApps: Map<string, { start: EmpowerPick[]; level18: EmpowerPick[] }> | null = null;
export function pentakillForOverlay(champion: string) {
  const map = (forApps ??= new Map(
    pentakill().map((r) => [
      r.champion,
      {
        start: r.startOptions.map((o) => ({ slot: o.slot, score: o.score })),
        level18: r.level18Options.map((o) => ({ slot: o.slot, score: o.score })),
      },
    ]),
  ));
  return map.get(champion) ?? null;
}

function read(): PentakillRow[] {
  // "{live}+": each champion's Empower rows pooled with earlier patches where they didn't change (lib/aramhex-real.ts
  // poolTables), so a new patch's first days don't stand alone (Nico 2026-12-11: patch+ wherever possible).
  const hist = aramhexHistory<Record<string, Record<string, [number, number]>>>("augments").map((h) => h.table);
  if (!hist.length) return [];
  const empowers = (t: Record<string, [number, number]> | undefined) =>
    Object.fromEntries(Object.values(SLOTS).flatMap((id) => (t?.[id] ? [[id, t[id]] as const] : [])));
  const data = Object.fromEntries(Object.keys(hist[0]).map((key) => [key, pooledRows(hist.map((t) => empowers(t[key])))]));
  const byKey = new Map(Object.entries(championIds).map(([alias, key]) => [String(key), alias]));
  const client = windowJson<{ champions: { alias: string; abilities?: Ability[] }[] }>("champions/data.js");
  const abilities = new Map((client?.champions ?? []).map((c) => [c.alias, new Map((c.abilities ?? []).map((a) => [a.slot, a]))]));
  type Opt = { champion: string; slot: Slot; games: number; wins: number; base: number };
  const champs: { champion: string; games: number; opts: Opt[] }[] = [];
  for (const [key, augs] of Object.entries(data)) {
    const champion = byKey.get(key);
    if (!champion) continue;
    const count = (s: Slot) => augs[SLOTS[s]] ?? [0, 0];
    const basics = (["Q", "W", "E"] as Slot[]).map((s) => [s, ...count(s)] as const);
    const g = basics.reduce((t, [, n]) => t + n, 0);
    const w = basics.reduce((t, [, , k]) => t + k, 0);
    if (g < 200) continue;
    const opts = (["Q", "W", "E", "R"] as Slot[]).map((s) => ({ champion, slot: s, games: count(s)[0], wins: count(s)[1], base: w / g }));
    champs.push({ champion, games: g, opts });
  }
  const all = champs.flatMap((c) => c.opts);
  const shrunk = shrunkLifts(all);
  const lifts = new Map(all.map((o, k) => [o, shrunk[k]]));
  // DOOM's games all reach level 18: judge it against DOOM's average lift on every champion, not the basics'.
  const doom = all.filter((o) => o.slot === "R" && o.games > 0);
  const doomShift = doom.length ? doom.reduce((t, o) => t + lifts.get(o)! * o.games, 0) / doom.reduce((t, o) => t + o.games, 0) : 0;
  const level18Lift = (o: Opt) => lifts.get(o)! - (o.slot === "R" ? doomShift : 0);
  const v = (o: Opt) => (o.base * (1 - o.base)) / Math.max(1, o.games);
  // The best by DeepScore (Nico 2026-12-06: "best option using DeepScore rather than most popular"): the highest
  // shrunk lift among the Empowers that may lead (MIN_GAMES real games, as builds lead), not only among the ones a
  // quarter of players take; a level 18 pick the same way, among the others.
  const picks = champs.map((c) => {
    const basics = c.opts.filter((o) => o.slot !== "R");
    const top = Math.max(...basics.map((o) => o.games));
    const lifted = (o: Opt) => ({ o, games: o.games, lift: lifts.get(o)! });
    const ranked = byDeepScore(basics.map(lifted)).map((x) => x.o);
    const [start, second] = ranked;
    const close = second && second.games >= MIN_SHARE * top && lifts.get(start)! - lifts.get(second)! < 2 * Math.sqrt(v(start) + v(second));
    const all18 = byDeepScore(c.opts.filter((o) => o.games > 0).map((o) => ({ o, games: o.games, lift: level18Lift(o) }))).map((x) => x.o);
    // The level 18 pick is the first of that list other than the start pick, so the tab and the apps' list agree.
    // Ranking the others on their own disagreed when no Empower has MIN_GAMES (a patch's first day): only the most
    // played may lead then, and without the start pick a different one is the most played (16.24 day one,
    // Fiddlesticks: Q picked, R listed first).
    const later = all18.find((o) => o !== start) ?? second;
    return { c, start, later, close: close ? second.slot : null, ranked, all18 };
  });
  const startLifts = picks.map((p) => lifts.get(p.start)!);
  const laterLifts = picks.map((p) => level18Lift(p.later));
  const startGrades = grade(startLifts);
  const laterGrades = grade(laterLifts);
  return picks.map((p, k) => {
    const own = abilities.get(p.c.champion);
    const option = (list: Opt[], lift: (o: Opt) => number, ref: number[]): EmpowerOption[] => {
      const total = list.reduce((t, o) => t + o.games, 0);
      const lead = mayLead(list);
      return list.map((o) => ({
        slot: o.slot,
        name: own?.get(o.slot)?.name ?? "",
        icon: own?.get(o.slot)?.icon ?? "",
        score: gradeAgainst([lift(o)], ref)[0].deepScore,
        games: o.games,
        share: total ? o.games / total : 0,
        lead: lead(o),
      }));
    };
    return {
      champion: p.c.champion,
      start: p.start.slot,
      level18: p.later.slot,
      startName: own?.get(p.start.slot)?.name ?? "",
      level18Name: own?.get(p.later.slot)?.name ?? "",
      startIcon: own?.get(p.start.slot)?.icon ?? "",
      level18Icon: own?.get(p.later.slot)?.icon ?? "",
      startScore: startGrades[k].deepScore,
      level18Score: laterGrades[k].deepScore,
      games: p.c.games,
      closeCall: p.close,
      startOptions: option(p.ranked, (o) => lifts.get(o)!, startLifts),
      level18Options: option(p.all18, level18Lift, laterLifts),
    };
  });
}
