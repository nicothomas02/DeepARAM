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
export type Me = { championId: number; teamId?: number; stats: MyStats };
export type HistoryGame = {
  gameId?: number;
  gameCreation: number;
  gameDuration: number;
  gameVersion?: string;
  /** [seconds, x, y, killer participantId, victim participantId] for every champion kill (from the game's timeline). */
  killMap?: number[][];
  participants: ({ puuid?: string; participantId?: number } & Partial<Me>)[];
};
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

// ---------- players you played with ----------
// Only from the player's own saved games: each game keeps its teammates' Riot IDs and a few of their stats
// (lib/match-history.ts). Nothing is looked up about anyone (no Riot API, no other accounts), so a teammate's
// "page" is only the games you played together.

/** A teammate as a saved game keeps them. */
type MateRow = { championId?: number; teamId?: number; puuid?: string; riotIdGameName?: string; riotIdTagline?: string; stats?: Partial<MyStats> };

/** The key a teammate is grouped by: their Riot ID, lower case (Riot IDs aren't case-sensitive). Null for none. */
export function allyKey(name?: string, tag?: string): string | null {
  const n = (name ?? "").trim();
  if (!n) return null;
  return `${n}#${(tag ?? "").trim()}`.toLowerCase();
}

type Together = { g: HistoryGame; p: Me; m: MateRow };

/** Every game with a teammate, newest first, grouped by teammate. */
function togetherByAlly(games: HistoryGame[], me: string) {
  const out = new Map<string, { name: string; list: Together[] }>();
  for (const x of mine(games, me).sort(newestFirst)) {
    for (const m of x.g.participants as MateRow[]) {
      if (m.puuid === me || (x.p.teamId !== undefined && m.teamId !== x.p.teamId)) continue;
      const key = allyKey(m.riotIdGameName, m.riotIdTagline);
      if (!key) continue;
      const a = out.get(key) ?? { name: m.riotIdTagline ? `${m.riotIdGameName}#${m.riotIdTagline}` : m.riotIdGameName!, list: [] };
      a.list.push({ ...x, m });
      out.set(key, a);
    }
  }
  return out;
}

const theirKda = (list: Together[]) =>
  (list.reduce((s, x) => s + (x.m.stats?.kills ?? 0) + (x.m.stats?.assists ?? 0), 0)) / Math.max(1, list.reduce((s, x) => s + (x.m.stats?.deaths ?? 0), 0));

/** The teammates you played with at least `min` times: games and record together, your DeepScore together (each ally
 *  against your other allies, starting from your win rate with them and trusting few games less), their KDA and
 *  damage, the champions they played most, and how many other players you met fewer times. */
export function allies(games: HistoryGame[], me: string, min = 2) {
  const all = mine(games, me);
  if (!all.length) return null;
  const mean = all.filter((x) => x.p.stats.win).length / all.length;
  const groups = [...togetherByAlly(games, me)];
  const rows = groups
    .filter(([, a]) => a.list.length >= min)
    .map(([key, a]) => {
      const w = a.list.filter((x) => x.p.stats.win).length;
      const champs = new Map<number, number>();
      for (const x of a.list) if (x.m.championId) champs.set(x.m.championId, (champs.get(x.m.championId) ?? 0) + 1);
      return {
        key,
        name: a.name,
        n: a.list.length,
        w,
        kda: theirKda(a.list),
        damage: Math.round(a.list.reduce((s, x) => s + (x.m.stats?.totalDamageDealtToChampions ?? 0), 0) / a.list.length),
        last: a.list[0].g.gameCreation,
        champs: [...champs].sort((p, q) => q[1] - p[1]).map(([id]) => id),
      };
    });
  const scores = personalScores(rows, mean);
  return {
    rows: rows.map((r, i) => ({ ...r, deepScore: scores[i].deepScore, edge: scores[i].edge })),
    once: groups.filter(([, a]) => a.list.length < min).length,
  };
}

/** Your games with one teammate: record against your other games, their KDA and damage, your champions with them,
 *  theirs, your champion + theirs pairs, and every game, newest first. Null when you never played with them. */
export function allyStats(games: HistoryGame[], me: string, key: string) {
  const all = mine(games, me);
  const a = togetherByAlly(games, me).get(key);
  if (!a || !all.length) return null;
  const on = a.list;
  const ids = new Set(on.map((x) => x.g));
  const others = all.filter((x) => !ids.has(x.g));
  const w = on.filter((x) => x.p.stats.win).length;
  const myT = empty();
  on.forEach((x) => add(myT, x));
  const allT = empty();
  all.forEach((x) => add(allT, x));

  const tally = <K>(keyOf: (x: Together) => K) => {
    const m = new Map<K, { n: number; w: number }>();
    for (const x of on) {
      const k = keyOf(x);
      const c = m.get(k) ?? { n: 0, w: 0 };
      c.n++;
      if (x.p.stats.win) c.w++;
      m.set(k, c);
    }
    const rows = [...m].map(([k, c]) => ({ key: k, ...c }));
    const scores = personalScores(rows, w / on.length);
    return rows.map((r, i) => ({ ...r, deepScore: scores[i].deepScore, edge: scores[i].edge }));
  };
  const n = on.length;
  return {
    name: a.name,
    games: n,
    wins: w,
    otherRate: others.length ? others.filter((x) => x.p.stats.win).length / others.length : null,
    theirKda: theirKda(on),
    theirKills: on.reduce((s, x) => s + (x.m.stats?.kills ?? 0), 0) / n,
    theirDeaths: on.reduce((s, x) => s + (x.m.stats?.deaths ?? 0), 0) / n,
    theirAssists: on.reduce((s, x) => s + (x.m.stats?.assists ?? 0), 0) / n,
    theirDamage: Math.round(on.reduce((s, x) => s + (x.m.stats?.totalDamageDealtToChampions ?? 0), 0) / n),
    myKda: kda(myT),
    myKdaAll: kda(allT),
    outDamaged: on.filter((x) => (x.m.stats?.totalDamageDealtToChampions ?? 0) > x.p.stats.totalDamageDealtToChampions).length / n,
    first: on[n - 1].g.gameCreation,
    last: on[0].g.gameCreation,
    mine: tally((x) => x.p.championId),
    theirs: tally((x) => x.m.championId ?? 0).filter((r) => r.key > 0),
    duos: tally((x) => `${x.p.championId}-${x.m.championId ?? 0}`),
    list: on.map((x) => ({
      id: x.g.gameId ?? x.g.gameCreation,
      played: x.g.gameCreation,
      duration: x.g.gameDuration,
      win: x.p.stats.win,
      mine: x.p.championId,
      theirs: x.m.championId ?? 0,
      kills: x.p.stats.kills,
      deaths: x.p.stats.deaths,
      assists: x.p.stats.assists,
      theirKda: `${x.m.stats?.kills ?? 0} / ${x.m.stats?.deaths ?? 0} / ${x.m.stats?.assists ?? 0}`,
    })),
  };
}

// ---------- your form by patch ----------

/** Your record on each patch you played (client version "16.24"), newest first, with your DeepScore per patch
 *  against your other patches. */
export function byPatch(games: HistoryGame[], me: string) {
  const all = mine(games, me);
  if (!all.length) return [];
  const m = new Map<string, Tally>();
  for (const x of all) {
    const v = /^(\d+)\.(\d+)/.exec(x.g.gameVersion ?? "");
    if (!v) continue;
    const key = `${v[1]}.${v[2]}`;
    const t = m.get(key) ?? empty();
    add(t, x);
    m.set(key, t);
  }
  const rows = [...m].map(([patch, t]) => ({ patch, ...t, kda: kda(t) }));
  const scores = personalScores(rows, all.filter((x) => x.p.stats.win).length / all.length);
  const order = (p: string) => p.split(".").reduce((a, b) => a * 100 + Number(b), 0);
  return rows.map((r, i) => ({ ...r, deepScore: scores[i].deepScore, edge: scores[i].edge })).sort((a, b) => order(b.patch) - order(a.patch));
}

// ---------- how you die ----------
// From each game's kill list (killMap), as the old Stats window and the app's dashboard read it: deaths per game, how
// often a death wasn't traded (no kill by your team from 3 s before to 10 s after it), how often you were your team's
// first death in a fight (kills no more than 15 s apart, 2+ deaths), and which enemy champions kill you most.
const TRADE_BEFORE = 3;
const TRADE_AFTER = 10;
const FIGHT_GAP = 15;

export function deathFacts(games: HistoryGame[], me: string) {
  const all = mine(games, me);
  let withMap = 0;
  let deaths = 0;
  let caught = 0;
  let fights = 0;
  let first = 0;
  const killers = new Map<number, { faced: number; kills: number }>();
  for (const { g, p } of all) {
    const pid = (p as { participantId?: number }).participantId;
    if (!Array.isArray(g.killMap) || pid === undefined) continue;
    withMap++;
    const roster = new Map(g.participants.filter((q) => q.participantId !== undefined).map((q) => [q.participantId!, q]));
    const team = (id: number) => roster.get(id)?.teamId;
    const mineTeam = p.teamId;
    for (const champ of new Set(g.participants.filter((q) => q.teamId !== mineTeam && q.championId).map((q) => q.championId!))) {
      const k = killers.get(champ) ?? { faced: 0, kills: 0 };
      k.faced++;
      killers.set(champ, k);
    }
    const kills = g.killMap.filter((k) => Array.isArray(k) && k.length >= 5).sort((a, b) => a[0] - b[0]);
    for (const [secs, , , killer, victim] of kills) {
      if (victim !== pid) continue;
      deaths++;
      if (!kills.some(([s2, , , k2, v2]) => s2 >= secs - TRADE_BEFORE && s2 <= secs + TRADE_AFTER && team(k2) === mineTeam && team(v2) !== mineTeam)) caught++;
      const champ = killer && team(killer) !== mineTeam ? roster.get(killer)?.championId : undefined;
      if (champ) killers.get(champ)!.kills++;
    }
    const groups: number[][][] = [];
    for (const k of kills) {
      const last = groups[groups.length - 1];
      if (last && k[0] - last[last.length - 1][0] <= FIGHT_GAP) last.push(k);
      else groups.push([k]);
    }
    for (const f of groups) {
      if (f.length < 2 || !f.some((k) => k[4] === pid)) continue;
      fights++;
      if (f.find((k) => team(k[4]) === mineTeam)?.[4] === pid) first++;
    }
  }
  const allDeaths = all.reduce((s, x) => s + x.p.stats.deaths, 0);
  const secs = all.reduce((s, x) => s + x.g.gameDuration, 0);
  return {
    games: all.length,
    withMap,
    deathsPerGame: all.length ? allDeaths / all.length : 0,
    minutesPerDeath: allDeaths ? secs / 60 / allDeaths : null,
    notTraded: deaths ? caught / deaths : null,
    diedFirst: fights ? first / fights : null,
    killers: [...killers].map(([id, k]) => ({ id, ...k, perGame: k.kills / k.faced })),
  };
}

// ---------- who you win with and against ----------

/** Your record by the classes on your team and on the other team (Riot's champion classes, `classOf`): each class
 *  with the games it was there, your win rate, and the gap to your games without it; your DeepScore with each. */
export function teamMakeup(games: HistoryGame[], me: string, classOf: (championId: number) => string | undefined) {
  const all = mine(games, me);
  if (!all.length) return null;
  const mean = all.filter((x) => x.p.stats.win).length / all.length;
  const tally = (side: "ally" | "enemy") => {
    const m = new Map<string, { n: number; w: number }>();
    for (const x of all) {
      const cls = new Set<string>();
      for (const q of x.g.participants) {
        if (q.puuid === me || !q.championId || q.teamId === undefined) continue;
        if ((side === "ally") !== (q.teamId === x.p.teamId)) continue;
        const c = classOf(q.championId);
        if (c) cls.add(c);
      }
      for (const c of cls) {
        const t = m.get(c) ?? { n: 0, w: 0 };
        t.n++;
        if (x.p.stats.win) t.w++;
        m.set(c, t);
      }
    }
    const rows = [...m].map(([cls, t]) => {
      const without = { n: all.length - t.n, w: all.filter((x) => x.p.stats.win).length - t.w };
      return { cls, ...t, gap: without.n ? t.w / t.n - without.w / without.n : 0 };
    });
    const scores = personalScores(rows, mean);
    return rows.map((r, i) => ({ ...r, deepScore: scores[i].deepScore, edge: scores[i].edge }));
  };
  return { allies: tally("ally"), enemies: tally("enemy") };
}
