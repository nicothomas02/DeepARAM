// My Stats on /account (components/AppStats.tsx), from the games the DeepARAM app saved to this account: the totals,
// every champion played, and one champion's own games, augments and items. No data imports, so it runs in the browser.

import { grade, lowerBound, type Graded } from "./deepscore";

export type MyStats = {
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  totalDamageDealtToChampions: number;
} & Partial<Record<`playerAugment${1 | 2 | 3 | 4 | 5 | 6}` | `item${0 | 1 | 2 | 3 | 4 | 5 | 6}`, number>>;
export type Me = { championId: number; stats: MyStats };
export type HistoryGame = { gameId?: number; gameCreation: number; gameDuration: number; participants: ({ puuid?: string } & Partial<Me>)[] };
type Mine = { g: HistoryGame; p: Me };

/** Pseudo-games pulling each pick toward the player's own average before it's scored, so a 2-0 champion doesn't
 *  outrank a 30-15 one. */
export const PERSONAL_PRIOR = 10;

/** The player's own participant in each game that has one. */
export function mine(games: HistoryGame[], me: string): Mine[] {
  return games
    .map((g) => ({ g, p: g.participants.find((p) => p.puuid === me) as Me | undefined }))
    .filter((x): x is Mine => !!x.p?.stats && typeof x.p.championId === "number");
}

/** DeepScore for each of the player's own picks (champions, or one champion's augments or items), against the rest
 *  of that list: the same 0-100 scale as the site's DeepScore (lib/deepscore.ts), ranked on the low end of each win
 *  rate's likely range after pulling it toward the player's own win rate, so picks with few games count less. */
export function personalScores(picks: { n: number; w: number }[], mean: number): Graded[] {
  return grade(picks.map((p) => lowerBound(p.w / Math.max(1, p.n), p.n, mean, PERSONAL_PRIOR)));
}

type Tally = { n: number; w: number; k: number; d: number; a: number; dmg: number; secs: number; last: number };
const empty = (): Tally => ({ n: 0, w: 0, k: 0, d: 0, a: 0, dmg: 0, secs: 0, last: 0 });
function add(t: Tally, { g, p }: Mine) {
  t.n++;
  if (p.stats.win) t.w++;
  t.k += p.stats.kills;
  t.d += p.stats.deaths;
  t.a += p.stats.assists;
  t.dmg += p.stats.totalDamageDealtToChampions;
  t.secs += g.gameDuration;
  t.last = Math.max(t.last, g.gameCreation);
}
const kda = (t: Tally) => (t.k + t.a) / Math.max(1, t.d);
const newestFirst = (a: Mine, b: Mine) => b.g.gameCreation - a.g.gameCreation;

/** Totals, recent form and every champion played, each with its DeepScore among the player's champions. */
export function summary(games: HistoryGame[], me: string, alias: (id: number) => string | undefined, recent = 20) {
  const list = mine(games, me);
  if (!list.length) return null;
  const all = empty();
  const champs = new Map<number, Tally>();
  for (const x of list) {
    add(all, x);
    const c = champs.get(x.p.championId) ?? empty();
    add(c, x);
    champs.set(x.p.championId, c);
  }
  const rate = all.w / all.n;
  const rows = [...champs].map(([id, c]) => ({ id, alias: alias(id) ?? "", ...c, kda: kda(c) }));
  const scores = personalScores(rows, rate);
  return {
    games: all.n,
    wins: all.w,
    kda: kda(all),
    damage: Math.round(all.dmg / all.n),
    last: all.last,
    recent: list
      .slice()
      .sort(newestFirst)
      .slice(0, recent)
      .map((x) => ({ win: x.p.stats.win, champ: alias(x.p.championId) ?? "" })),
    champions: rows.map((c, i) => ({ ...c, deepScore: scores[i].deepScore, edge: scores[i].edge })),
  };
}

const AUGMENT_SLOTS = [1, 2, 3, 4, 5, 6] as const;
const ITEM_SLOTS = [0, 1, 2, 3, 4, 5, 6] as const;

/** One champion's games: totals against the player's other games, its augments and finished items (`known` says
 *  which item ids count) with their own DeepScores, and every game, newest first. Null if they haven't played it. */
export function championStats(games: HistoryGame[], me: string, championId: number, known: (item: number) => boolean) {
  const list = mine(games, me);
  const on = list.filter((x) => x.p.championId === championId).sort(newestFirst);
  if (!on.length) return null;
  const t = empty();
  on.forEach((x) => add(t, x));
  const others = list.filter((x) => x.p.championId !== championId);
  const otherRate = others.length ? others.filter((x) => x.p.stats.win).length / others.length : null;
  const played = new Map<number, number>();
  for (const x of list) played.set(x.p.championId, (played.get(x.p.championId) ?? 0) + 1);
  const rank = [...played.values()].filter((n) => n > on.length).length + 1;

  const picks = (ids: (x: Mine) => number[]) => {
    const m = new Map<number, { n: number; w: number }>();
    for (const x of on)
      for (const id of new Set(ids(x))) {
        const c = m.get(id) ?? { n: 0, w: 0 };
        c.n++;
        if (x.p.stats.win) c.w++;
        m.set(id, c);
      }
    const rows = [...m].map(([id, c]) => ({ id, ...c }));
    const scores = personalScores(rows, t.w / t.n);
    return rows.map((r, i) => ({ ...r, deepScore: scores[i].deepScore, edge: scores[i].edge }));
  };
  const augments = (x: Mine) => AUGMENT_SLOTS.map((i) => x.p.stats[`playerAugment${i}`] ?? 0).filter((id) => id > 0);
  const items = (x: Mine) => ITEM_SLOTS.map((i) => x.p.stats[`item${i}`] ?? 0).filter((id) => id > 0 && known(id));

  return {
    games: t.n,
    wins: t.w,
    kda: kda(t),
    kills: t.k / t.n,
    deaths: t.d / t.n,
    assists: t.a / t.n,
    damage: Math.round(t.dmg / t.n),
    duration: Math.round(t.secs / t.n),
    otherRate,
    rank,
    augments: picks(augments),
    items: picks(items),
    list: on.map((x) => ({
      id: x.g.gameId ?? x.g.gameCreation,
      played: x.g.gameCreation,
      duration: x.g.gameDuration,
      win: x.p.stats.win,
      kills: x.p.stats.kills,
      deaths: x.p.stats.deaths,
      assists: x.p.stats.assists,
      damage: x.p.stats.totalDamageDealtToChampions,
      augments: augments(x),
      items: items(x),
    })),
  };
}
