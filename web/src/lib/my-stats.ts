// My Stats on /account (components/AppStats.tsx), from the games the DeepARAM app saved to this account: the totals,
// every champion played, and one champion's own games, augments and items. No data imports, so it runs in the browser.

import { grade, gradeAgainst, lowerBound, type Graded } from "./deepscore";
import { playParts, playScore } from "./play-score";
import { setOf } from "./sets";

export type MyStats = {
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  totalDamageDealtToChampions: number;
  totalDamageTaken?: number;
  totalHeal?: number;
  largestKillingSpree?: number;
  pentaKills?: number;
  quadraKills?: number;
  /** Year-in-review stats (Nico 2026-12-17): only on games the app saved after they were added. */
  doubleKills?: number;
  tripleKills?: number;
  largestMultiKill?: number;
  physicalDamageDealtToChampions?: number;
  magicDamageDealtToChampions?: number;
  trueDamageDealtToChampions?: number;
  damageSelfMitigated?: number;
  timeCCingOthers?: number;
  goldEarned?: number;
  longestTimeSpentLiving?: number;
  largestCriticalStrike?: number;
  turretKills?: number;
  damageDealtToTurrets?: number;
  gameEndedInSurrender?: boolean;
  gameEndedInEarlySurrender?: boolean;
  /** Ability (Q, W, E, R) and summoner spell casts, skillshots, pings, time dead: games saved after 2026-12-17. */
  spell1Casts?: number;
  spell2Casts?: number;
  spell3Casts?: number;
  spell4Casts?: number;
  summoner1Casts?: number;
  summoner2Casts?: number;
  skillshotsHit?: number;
  skillshotsDodged?: number;
  totalPings?: number;
  totalTimeSpentDead?: number;
} & Partial<Record<`playerAugment${1 | 2 | 3 | 4 | 5 | 6}` | `item${0 | 1 | 2 | 3 | 4 | 5 | 6}`, number>>;
export type Me = { championId: number; teamId?: number; stats: MyStats; spells?: number[] };
export type HistoryGame = {
  gameId?: number;
  gameCreation: number;
  gameDuration: number;
  gameVersion?: string;
  /** [seconds, x, y, killer participantId, victim participantId] for every champion kill (from the game's timeline). */
  killMap?: number[][];
  participants: ({ puuid?: string; participantId?: number } & Partial<Me>)[];
  /** The champions the player could have played in champion select (their rolls and the bench), from the app's log. */
  choice?: number[];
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

/** Pseudo-games of an average game added to each champion's results and contribution parts (lib/play-score.ts), so
 *  a few good games don't lift a champion on their own. Each is game-to-game noise over the real spread between the
 *  player's champions (empirical Bayes, research/personal-score/shrink.py): results settle faster than contribution. */
export const PLAY_PRIOR = { res: 6, con: 13 } as const;
/** One game's spread on each part (takedowns, fewer deaths; damage, taken, healing): each average is ranked on the
 *  low end of its likely range (one spread over the root of games), as the win-rate part is (lib/deepscore.ts
 *  lowerBound), so champions with few games sit lower instead of riding one or two big games. */
const PLAY_SPREAD = { res: [0.98, 0.91], con: [1.21, 0.65, 1.27] } as const;

const zs = (v: number[]) => {
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) || 1;
  return v.map((x) => (x - m) / sd);
};
/** Several columns put on one scale across the list each, averaged, then put on one scale again. */
const zMean = (cols: number[][]) => {
  const zc = cols.map(zs);
  return zs(zc[0].map((_, i) => zc.reduce((a, c) => a + c[i], 0) / zc.length));
};

/** Champion DeepScore in balanced thirds (Nico 2026-12-11: "make sure personal champ deepscores aren't
 *  overweighting anything"): win rate (as personalScores), results (takedowns, fewer deaths) and contribution
 *  (damage, damage taken, healing, leaning to the champion's usual role), the last two against other players on that
 *  champion and build (lib/play-score.ts playParts). Every part is put on one scale across the list, so none outweighs
 *  the others; games played only decide how far each champion is trusted. The edge stays the win-rate one.
 *  Falls back to personalScores when no game can be compared. research/personal-score/balance_eq.py. */
export function blendedScores(picks: { n: number; w: number; pn: number; res: number[]; con: number[] }[], mean: number): Graded[] {
  const wins = picks.map((p) => lowerBound(p.w / Math.max(1, p.n), p.n, mean, PERSONAL_PRIOR));
  const base = gradeAgainst(wins, wins);
  if (picks.length < 2 || !picks.some((p) => p.pn > 0)) return base;
  const avg = (key: "res" | "con", i: number) =>
    picks.map((p) => p[key][i] / (p.pn + PLAY_PRIOR[key]) - PLAY_SPREAD[key][i] / Math.sqrt(p.pn + PLAY_PRIOR[key]));
  const results = zMean([avg("res", 0), avg("res", 1)]);
  const contribution = zMean([avg("con", 0), avg("con", 1), avg("con", 2)]);
  const zw = zs(wins);
  return grade(zw.map((w, i) => w + results[i] + contribution[i])).map((g, i) => ({ ...g, edge: base[i].edge }));
}

type Tally = { n: number; w: number; k: number; d: number; a: number; dmg: number; secs: number; last: number; play: number; pn: number; res: number[]; con: number[] };
const empty = (): Tally => ({ n: 0, w: 0, k: 0, d: 0, a: 0, dmg: 0, secs: 0, last: 0, play: 0, pn: 0, res: [0, 0], con: [0, 0, 0] });
function add(t: Tally, { g, p }: Mine) {
  t.n++;
  const ps = playScore(p.championId, p.stats, g.gameDuration);
  const parts = ps === null ? null : playParts(p.championId, p.stats, g.gameDuration);
  if (ps !== null && parts) {
    t.play += ps;
    t.pn++;
    parts.results.forEach((v, i) => (t.res[i] += v));
    parts.contribution.forEach((v, i) => (t.con[i] += v));
  }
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
  // How often each champion was picked when it was there to pick (Nico 2026-12-15): game counts favour champions the
  // bench offers often; only games whose champion select the app recorded count.
  const had = new Map<number, number>();
  const took = new Map<number, number>();
  for (const { g, p } of list) {
    if (!g.choice?.includes(p.championId)) continue;
    for (const c of new Set(g.choice)) had.set(c, (had.get(c) ?? 0) + 1);
    took.set(p.championId, (took.get(p.championId) ?? 0) + 1);
  }
  const rows = [...champs].map(([id, c]) => ({ id, alias: alias(id) ?? "", ...c, kda: kda(c), had: had.get(id) ?? 0, took: took.get(id) ?? 0 }));
  const scores = blendedScores(rows, rate);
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
      .map((x) => ({ id: x.g.gameId ?? x.g.gameCreation, win: x.p.stats.win, champ: alias(x.p.championId) ?? "" })),
    /** Average play score over every game that has one: Play columns show each champion and game against it. */
    playMean: all.pn ? all.play / all.pn : 0,
    champions: rows.map((c, i) => ({ ...c, deepScore: scores[i].deepScore, edge: scores[i].edge })),
  };
}

/** Between-champion spread of each part of the balanced champion DeepScore (win rate; results and contribution, each
 *  the mean of its columns), from research/personal-score/shrink.py: one game's parts weighted like the champion
 *  score, so a trend moves with the same mix as the score itself. */
const PART_SPREAD = { win: 0.08, res: 0.26, con: 0.21 } as const;
/** Fewest games on each side of a trend, and how many standard errors a change needs: 2.5 keeps chance arrows under one
 *  across the ~30 champions that usually qualify (at 2, about one and a half would be noise). */
const TREND_MIN = 5;
const TREND_Z = 2.5;

export type ScoreTrend = { dir: "up" | "down"; set: string; recent: number; before: number };

/** Champion DeepScore trend: each champion's games in the newest set you played against its games before, on the
 *  balanced score's own mix of win, results and contribution (not win rate alone). Only changes beyond noise for the
 *  games played (TREND_Z standard errors) get a direction; others are left out. */
export function scoreTrends(games: HistoryGame[], me: string): Map<number, ScoreTrend> {
  const out = new Map<number, ScoreTrend>();
  const list = mine(games, me);
  const newest = list.reduce<Mine | null>((a, x) => (!a || x.g.gameCreation > a.g.gameCreation ? x : a), null);
  const set = newest ? setOfGame(newest.g) : null;
  if (!set) return out;
  const by = new Map<number, { recent: number[]; before: number[] }>();
  for (const { g, p } of list) {
    const parts = playParts(p.championId, p.stats, g.gameDuration);
    if (!parts) continue;
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const v = ((p.stats.win ? 1 : 0) - 0.5) / PART_SPREAD.win + mean(parts.results) / PART_SPREAD.res + mean(parts.contribution) / PART_SPREAD.con;
    const c = by.get(p.championId) ?? { recent: [], before: [] };
    (setOfGame(g) === set ? c.recent : c.before).push(v);
    by.set(p.championId, c);
  }
  const stat = (v: number[]) => {
    const m = v.reduce((a, b) => a + b, 0) / v.length;
    return { m, v: v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1) };
  };
  for (const [id, c] of by) {
    if (c.recent.length < TREND_MIN || c.before.length < TREND_MIN) continue;
    const r = stat(c.recent);
    const b = stat(c.before);
    const se = Math.sqrt(r.v / c.recent.length + b.v / c.before.length);
    if (Math.abs(r.m - b.m) > TREND_Z * se) out.set(id, { dir: r.m > b.m ? "up" : "down", set, recent: c.recent.length, before: c.before.length });
  }
  return out;
}

const AUGMENT_SLOTS = [1, 2, 3, 4, 5, 6] as const;
const ITEM_SLOTS = [0, 1, 2, 3, 4, 5, 6] as const;

/** One champion's games: totals against the player's other games, its augments and finished items (`known` says
 *  which item ids count) with their own DeepScores, and every game, newest first. Null if they haven't played it. */
export function championStats(games: HistoryGame[], me: string, championId: number, known: (item: number) => boolean, tierOf: (item: number) => string = () => "") {
  const list = mine(games, me);
  const on = list.filter((x) => x.p.championId === championId).sort(newestFirst);
  if (!on.length) return null;
  const t = empty();
  on.forEach((x) => add(t, x));
  const others = list.filter((x) => x.p.championId !== championId);
  const everyone = empty();
  list.forEach((x) => add(everyone, x));
  const otherRate = others.length ? others.filter((x) => x.p.stats.win).length / others.length : null;
  const played = new Map<number, number>();
  for (const x of list) played.set(x.p.championId, (played.get(x.p.championId) ?? 0) + 1);
  const rank = [...played.values()].filter((n) => n > on.length).length + 1;

  // Each pick scored against the others of its group only (items: of its tier, so a legendary isn't ranked against
  // components, Nico 2026-12-11; augments: one group).
  const picks = (ids: (x: Mine) => number[], groupOf: (id: number) => string = () => "") => {
    const m = new Map<number, { n: number; w: number }>();
    for (const x of on)
      for (const id of new Set(ids(x))) {
        const c = m.get(id) ?? { n: 0, w: 0 };
        c.n++;
        if (x.p.stats.win) c.w++;
        m.set(id, c);
      }
    const rows = [...m].map(([id, c]) => ({ id, ...c, tier: groupOf(id) }));
    const out = new Map<number, { deepScore: number; edge: number }>();
    for (const tier of new Set(rows.map((r) => r.tier))) {
      const part = rows.filter((r) => r.tier === tier);
      personalScores(part, t.w / t.n).forEach((g, i) => out.set(part[i].id, g));
    }
    return rows.map((r) => ({ ...r, deepScore: out.get(r.id)!.deepScore, edge: out.get(r.id)!.edge }));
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
    /** Average play score (lib/play-score.ts) in log-odds, null when no game has one. */
    play: t.pn ? t.play / t.pn : null,
    /** The same over all the player's games, to show this champion's against. */
    playMean: everyone.pn ? everyone.play / everyone.pn : 0,
    otherRate,
    rank,
    augments: picks(augments),
    items: picks(items, tierOf),
    list: on.map((x) => ({
      id: x.g.gameId ?? x.g.gameCreation,
      played: x.g.gameCreation,
      duration: x.g.gameDuration,
      win: x.p.stats.win,
      kills: x.p.stats.kills,
      deaths: x.p.stats.deaths,
      assists: x.p.stats.assists,
      damage: x.p.stats.totalDamageDealtToChampions,
      play: playScore(x.p.championId, x.p.stats, x.g.gameDuration),
      augments: augments(x),
      items: items(x),
    })),
  };
}

/** Every game, newest first, as a match history row: champion, result, K/D/A, damage, play score, augments and items. */
export function gameList(games: HistoryGame[], me: string, known: (item: number) => boolean) {
  return mine(games, me)
    .sort(newestFirst)
    .map((x) => ({
      id: x.g.gameId ?? x.g.gameCreation,
      championId: x.p.championId,
      played: x.g.gameCreation,
      duration: x.g.gameDuration,
      win: x.p.stats.win,
      kills: x.p.stats.kills,
      deaths: x.p.stats.deaths,
      assists: x.p.stats.assists,
      damage: x.p.stats.totalDamageDealtToChampions,
      play: playScore(x.p.championId, x.p.stats, x.g.gameDuration),
      augments: AUGMENT_SLOTS.map((i) => x.p.stats[`playerAugment${i}`] ?? 0).filter((id) => id > 0),
      items: ITEM_SLOTS.map((i) => x.p.stats[`item${i}`] ?? 0).filter((id) => id > 0 && known(id)),
    }));
}

/** Lifetime totals, the year-in-review way (Nico 2026-12-17: "personal stats inspired from sites like yearin.lol"):
 *  sums over every game, and over the games carrying each newer stat for those (`known` counts them). Damage by type,
 *  surrenders and summoner spells come as shares of the games that carry them. */
export function lifetime(games: HistoryGame[], me: string) {
  const list = mine(games, me);
  if (!list.length) return null;
  const sum = (f: (s: MyStats) => number | undefined) => list.reduce((a, x) => a + (f(x.p.stats) ?? 0), 0);
  const known = list.filter((x) => x.p.stats.goldEarned !== undefined);
  const ksum = (f: (s: MyStats) => number | undefined) => known.reduce((a, x) => a + (f(x.p.stats) ?? 0), 0);
  const phys = ksum((s) => s.physicalDamageDealtToChampions);
  const magic = ksum((s) => s.magicDamageDealtToChampions);
  const tru = ksum((s) => s.trueDamageDealtToChampions);
  const typed = phys + magic + tru;
  const surr = list.filter((x) => x.p.stats.gameEndedInSurrender !== undefined);
  const ended = (win: boolean, early = false) =>
    surr.filter((x) => x.p.stats.win === win && (early ? x.p.stats.gameEndedInEarlySurrender : x.p.stats.gameEndedInSurrender)).length;
  const withSpells = list.filter((x) => x.p.spells?.length);
  const spellGames = new Map<number, { n: number; w: number }>();
  for (const x of withSpells)
    for (const id of new Set(x.p.spells)) {
      const c = spellGames.get(id) ?? { n: 0, w: 0 };
      c.n++;
      if (x.p.stats.win) c.w++;
      spellGames.set(id, c);
    }
  return {
    games: list.length,
    secs: list.reduce((a, x) => a + x.g.gameDuration, 0),
    kills: sum((s) => s.kills),
    deaths: sum((s) => s.deaths),
    assists: sum((s) => s.assists),
    damage: sum((s) => s.totalDamageDealtToChampions),
    taken: sum((s) => s.totalDamageTaken),
    healing: sum((s) => s.totalHeal),
    quadras: sum((s) => s.quadraKills),
    pentas: sum((s) => s.pentaKills),
    /** Games carrying the newer stats below. */
    known: known.length,
    /** Double, triple, quadra and penta kills over the games that record all four. */
    multi: [ksum((s) => s.doubleKills), ksum((s) => s.tripleKills), ksum((s) => s.quadraKills), ksum((s) => s.pentaKills)],
    gold: ksum((s) => s.goldEarned),
    mitigated: ksum((s) => s.damageSelfMitigated),
    cc: ksum((s) => s.timeCCingOthers),
    turrets: ksum((s) => s.turretKills),
    /** Share of damage to champions that was physical, magic and true. */
    mix: typed > 0 ? { physical: phys / typed, magic: magic / typed, true: tru / typed } : null,
    /** Games that ended in a surrender: the enemy gave up (your wins) or your team did (your losses). */
    surrenders: surr.length ? { games: surr.length, theyGaveUp: ended(true), youGaveUp: ended(false), early: ended(true, true) + ended(false, true) } : null,
    /** Summoner spells by games taken, most taken first, with the games that carry them. */
    spells: withSpells.length ? { games: withSpells.length, list: [...spellGames].map(([id, c]) => ({ id, ...c })).sort((a, b) => b.n - a.n) } : null,
  };
}

/** Q + W + E + R casts in a game, or undefined when the game doesn't record them. */
export function casts(s: MyStats): number | undefined {
  if (s.spell1Casts === undefined) return undefined;
  return (s.spell1Casts ?? 0) + (s.spell2Casts ?? 0) + (s.spell3Casts ?? 0) + (s.spell4Casts ?? 0);
}

export type CastRow = {
  championId: number;
  games: number;
  /** Q + W + E + R casts per minute played. */
  perMin: number;
  /** Q, W, E, R casts per game. */
  keys: [number, number, number, number];
  /** Most Q + W + E + R casts in one game. */
  best: number;
  skillshotsHit: number;
  dodged: number;
};

/** Ability cast leaderboards (Nico 2026-12-17): lifetime casts by key, skillshots, pings, time dead, and the champions
 * you cast most with per minute (`minGames` games or more), over the games that record casts. */
export function castBoard(games: HistoryGame[], me: string, minGames = 5) {
  const list = mine(games, me).filter((x) => casts(x.p.stats) !== undefined);
  if (!list.length) return null;
  const sum = (f: (s: MyStats) => number | undefined) => list.reduce((a, x) => a + (f(x.p.stats) ?? 0), 0);
  const secs = list.reduce((a, x) => a + x.g.gameDuration, 0);
  const keys: [number, number, number, number] = [sum((s) => s.spell1Casts), sum((s) => s.spell2Casts), sum((s) => s.spell3Casts), sum((s) => s.spell4Casts)];
  const by = new Map<number, Mine[]>();
  for (const x of list) by.set(x.p.championId, [...(by.get(x.p.championId) ?? []), x]);
  const champions: CastRow[] = [];
  for (const [championId, xs] of by) {
    if (xs.length < minGames) continue;
    const s = (f: (s: MyStats) => number | undefined) => xs.reduce((a, x) => a + (f(x.p.stats) ?? 0), 0);
    const mins = xs.reduce((a, x) => a + x.g.gameDuration, 0) / 60;
    const k: [number, number, number, number] = [s((v) => v.spell1Casts), s((v) => v.spell2Casts), s((v) => v.spell3Casts), s((v) => v.spell4Casts)];
    champions.push({
      championId,
      games: xs.length,
      perMin: mins > 0 ? (k[0] + k[1] + k[2] + k[3]) / mins : 0,
      keys: k.map((v) => v / xs.length) as CastRow["keys"],
      best: Math.max(...xs.map((x) => casts(x.p.stats) ?? 0)),
      skillshotsHit: s((v) => v.skillshotsHit) / xs.length,
      dodged: s((v) => v.skillshotsDodged) / xs.length,
    });
  }
  champions.sort((a, b) => b.perMin - a.perMin);
  return {
    games: list.length,
    secs,
    keys,
    total: keys[0] + keys[1] + keys[2] + keys[3],
    perMin: secs > 0 ? (keys[0] + keys[1] + keys[2] + keys[3]) / (secs / 60) : 0,
    summoners: sum((s) => s.summoner1Casts) + sum((s) => s.summoner2Casts),
    skillshotsHit: sum((s) => s.skillshotsHit),
    dodged: sum((s) => s.skillshotsDodged),
    pings: sum((s) => s.totalPings),
    dead: sum((s) => s.totalTimeSpentDead),
    champions,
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

// ---------- set recaps ----------
// Per-set recaps (Nico 2026-12-10): the whole page can show one Mayhem set (lib/sets.ts) or all
// time, and a recap card sums that span up.

/** The set a saved game was played in ("Set 3"), from its client version; null without one. */
export function setOfGame(g: HistoryGame): string | null {
  const v = /^(\d+)\.(\d+)/.exec(g.gameVersion ?? "");
  return v ? setOf(`${v[1]}.${v[2]}`).name : null;
}

/** The sets you played games in, newest first, with how many. */
export function setsPlayed(games: HistoryGame[], me: string): { name: string; n: number }[] {
  const m = new Map<string, { n: number; last: number }>();
  for (const { g } of mine(games, me)) {
    const s = setOfGame(g);
    if (!s) continue;
    const c = m.get(s) ?? { n: 0, last: 0 };
    c.n++;
    c.last = Math.max(c.last, g.gameCreation);
    m.set(s, c);
  }
  return [...m].sort((a, b) => b[1].last - a[1].last).map(([name, c]) => ({ name, n: c.n }));
}

/** Only the games of one set (all games for null). */
export const inSet = (games: HistoryGame[], set: string | null) => (set ? games.filter((g) => setOfGame(g) === set) : games);

/** Longest run of wins, oldest to newest. */
function longestStreak(list: Mine[]) {
  let best = 0;
  let run = 0;
  for (const x of list.slice().sort((a, b) => a.g.gameCreation - b.g.gameCreation)) {
    run = x.p.stats.win ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** A span of games summed up: record, hours, kills and multikills, best streak, most played champions, your best
 *  champion by DeepScore (5+ games), most frequent teammate, most taken augment and your biggest damage game. */
export function recap(games: HistoryGame[], me: string) {
  const list = mine(games, me);
  if (!list.length) return null;
  const s = summary(games, me, () => "")!;
  const sum = (f: (x: Mine) => number) => list.reduce((t, x) => t + f(x), 0);
  const most = s.champions.slice().sort((a, b) => b.n - a.n || b.w - a.w);
  const best = s.champions.filter((c) => c.n >= 5).sort((a, b) => b.deepScore - a.deepScore)[0] ?? null;
  const mate = allies(games, me, 3)?.rows.sort((a, b) => b.n - a.n)[0] ?? null;
  const augs = new Map<number, { n: number; w: number }>();
  for (const x of list)
    for (const i of AUGMENT_SLOTS) {
      const id = x.p.stats[`playerAugment${i}`] ?? 0;
      if (id <= 0) continue;
      const c = augs.get(id) ?? { n: 0, w: 0 };
      c.n++;
      if (x.p.stats.win) c.w++;
      augs.set(id, c);
    }
  const aug = [...augs].sort((a, b) => b[1].n - a[1].n)[0];
  const top = list.reduce((a, b) => (b.p.stats.totalDamageDealtToChampions > a.p.stats.totalDamageDealtToChampions ? b : a));
  return {
    games: s.games,
    wins: s.wins,
    hours: sum((x) => x.g.gameDuration) / 3600,
    kills: sum((x) => x.p.stats.kills),
    pentas: sum((x) => x.p.stats.pentaKills ?? 0),
    quadras: sum((x) => x.p.stats.quadraKills ?? 0),
    streak: longestStreak(list),
    kda: s.kda,
    first: Math.min(...list.map((x) => x.g.gameCreation)),
    last: s.last,
    champions: most.slice(0, 3).map((c) => ({ id: c.id, n: c.n, w: c.w })),
    best: best && { id: best.id, n: best.n, w: best.w, deepScore: best.deepScore },
    mate: mate && { key: mate.key, name: mate.name, n: mate.n, w: mate.w },
    augment: aug ? { id: aug[0], ...aug[1] } : null,
    topDamage: { championId: top.p.championId, damage: top.p.stats.totalDamageDealtToChampions, played: top.g.gameCreation },
  };
}

// ---------- fun stats ----------
// Records, badges and fun facts (Nico 2026-12-10: "fun stats ... as many ideas as you can think of"). Records and
// badges match the app's stats window (dashboard/app.js RECORDS and BADGES) so both say the same thing.

type Rec = { label: string; value: number; shown: "int" | "num2" | "time"; game: { id: number; championId: number; played: number; win: boolean } };

/** Your single-game bests (and a few worsts), each with the game it came from. */
export function records(games: HistoryGame[], me: string): Rec[] {
  const list = mine(games, me);
  const defs: [string, (x: Mine) => number, Rec["shown"]][] = [
    ["Most kills", (x) => x.p.stats.kills, "int"],
    ["Most assists", (x) => x.p.stats.assists, "int"],
    ["Most deaths", (x) => x.p.stats.deaths, "int"],
    ["Most damage", (x) => x.p.stats.totalDamageDealtToChampions, "int"],
    ["Most damage taken", (x) => x.p.stats.totalDamageTaken ?? 0, "int"],
    ["Most healing", (x) => x.p.stats.totalHeal ?? 0, "int"],
    ["Longest killing spree", (x) => x.p.stats.largestKillingSpree ?? 0, "int"],
    ["Best KDA", (x) => (x.p.stats.kills + x.p.stats.assists) / Math.max(1, x.p.stats.deaths), "num2"],
    ["Most damage per minute", (x) => (x.g.gameDuration > 0 ? x.p.stats.totalDamageDealtToChampions / (x.g.gameDuration / 60) : 0), "int"],
    ["Longest time alive", (x) => x.p.stats.longestTimeSpentLiving ?? 0, "time"],
    ["Most gold", (x) => x.p.stats.goldEarned ?? 0, "int"],
    ["Most damage mitigated", (x) => x.p.stats.damageSelfMitigated ?? 0, "int"],
    ["Biggest critical strike", (x) => x.p.stats.largestCriticalStrike ?? 0, "int"],
    ["Most ability casts", (x) => casts(x.p.stats) ?? 0, "int"],
    ["Most skillshots hit", (x) => x.p.stats.skillshotsHit ?? 0, "int"],
    ["Most skillshots dodged", (x) => x.p.stats.skillshotsDodged ?? 0, "int"],
    ["Most pings", (x) => x.p.stats.totalPings ?? 0, "int"],
    ["Longest game", (x) => x.g.gameDuration, "time"],
    ["Fastest win", (x) => (x.p.stats.win && x.g.gameDuration > 0 ? -x.g.gameDuration : -Infinity), "time"],
  ];
  const out: Rec[] = [];
  for (const [label, f, shown] of defs) {
    let best: Mine | null = null;
    let bv = -Infinity;
    for (const x of list) {
      const v = f(x);
      if (v > bv) [bv, best] = [v, x];
    }
    if (!best || !Number.isFinite(bv) || (bv <= 0 && label !== "Fastest win")) continue;
    out.push({ label, value: Math.abs(bv), shown, game: { id: best.g.gameId ?? best.g.gameCreation, championId: best.p.championId, played: best.g.gameCreation, win: best.p.stats.win } });
  }
  return out;
}

/** Badges with progress toward each, as the app's stats window counts them. */
export function badges(games: HistoryGame[], me: string) {
  const list = mine(games, me);
  const count = (f: (x: Mine) => boolean) => list.filter(f).length;
  const max = (f: (x: Mine) => number) => list.reduce((m, x) => Math.max(m, f(x)), 0);
  const perChamp = (wins: boolean) => {
    const m = new Map<number, number>();
    for (const x of list) if (!wins || x.p.stats.win) m.set(x.p.championId, (m.get(x.p.championId) ?? 0) + 1);
    return Math.max(0, ...m.values());
  };
  const augs = new Set(list.flatMap((x) => AUGMENT_SLOTS.map((i) => x.p.stats[`playerAugment${i}`] ?? 0).filter((id) => id > 0)));
  const s = (x: Mine) => x.p.stats;
  const defs: [string, string, number, number][] = [
    ["Pentakill", "Get a pentakill", count((x) => (s(x).pentaKills ?? 0) > 0), 1],
    ["Quadra", "Get a quadra kill", count((x) => (s(x).quadraKills ?? 0) + (s(x).pentaKills ?? 0) > 0), 1],
    ["Legendary", "Kill 8 champions without dying", max((x) => s(x).largestKillingSpree ?? 0), 8],
    ["Massacre", "Get 25 kills in one game", max((x) => s(x).kills), 25],
    ["Helping hand", "Get 40 assists in one game", max((x) => s(x).assists), 40],
    ["Untouchable", "Win a game without dying", count((x) => s(x).win && s(x).deaths === 0), 1],
    ["Heavy hitter", "Deal 75,000 damage to champions in one game", max((x) => s(x).totalDamageDealtToChampions), 75000],
    ["Frontline", "Take 80,000 damage in one game", max((x) => s(x).totalDamageTaken ?? 0), 80000],
    ["Speedrun", "Win a game in under 15 minutes", count((x) => s(x).win && x.g.gameDuration > 0 && x.g.gameDuration < 900), 1],
    ["Marathon", "Play a game over 30 minutes", count((x) => x.g.gameDuration >= 1800), 1],
    ["Hot streak", "Win 5 games in a row", longestStreak(list), 5],
    ["Unstoppable", "Win 10 games in a row", longestStreak(list), 10],
    ["Main", "Win 10 games on one champion", perChamp(true), 10],
    ["One-trick", "Play 50 games on one champion", perChamp(false), 50],
    ["Explorer", "Play 50 different champions", new Set(list.map((x) => x.p.championId)).size, 50],
    ["Collector", "Pick 100 different augments", augs.size, 100],
    ["Regular", "Play 100 games", list.length, 100],
    ["Veteran", "Play 500 games", list.length, 500],
    ["Winner", "Win 250 games", count((x) => s(x).win), 250],
  ];
  return defs.map(([name, how, have, need]) => ({ name, how, have: Math.min(have, need), need, done: have >= need }));
}

const SESSION_GAP = 60 * 60 * 1000;
const REVENGE_WINDOW = 90;
/** Kill lead that counts as far ahead or far behind for big comebacks and throws. */
const BIG_LEAD = 5;
/** The closing seconds of a won game whose kills count as clutch. */
const CLUTCH_WINDOW = 120;

/** Fun facts from your games: first blood and first death, revenge kills, time to your first death, deathless games,
 *  your longest run on one champion, champion variety, late-night and last-game-of-the-night win rates, comebacks
 *  (wins after your team was behind on kills at 10 minutes), big comebacks and throws (won after 5+ kills behind, lost
 *  after 5+ ahead, at any point), the tilt check (next game of a session after a loss against after a win), your
 *  fastest three kills and clutch kills (share of your kills in won games that came in the last 2 minutes). Rates are
 *  null when nothing counts toward them. */
export function funFacts(games: HistoryGame[], me: string) {
  const list = mine(games, me).sort((a, b) => a.g.gameCreation - b.g.gameCreation);
  if (!list.length) return null;
  let maps = 0;
  let firstBlood = 0;
  let firstDeath = 0;
  let deaths = 0;
  let avenged = 0;
  let firstDeathSecs = 0;
  let firstDeathGames = 0;
  let behind = 0;
  let comebacks = 0;
  let wayBehind = 0;
  let bigComebacks = 0;
  let wayAhead = 0;
  let throws = 0;
  let triple: { secs: number; championId: number } | null = null;
  let winKills = 0;
  let clutch = 0;
  for (const { g, p } of list) {
    const pid = (p as { participantId?: number }).participantId;
    if (!Array.isArray(g.killMap) || pid === undefined || !g.killMap.length) continue;
    maps++;
    const team = new Map(g.participants.filter((q) => q.participantId !== undefined).map((q) => [q.participantId!, q.teamId]));
    const kills = g.killMap.filter((k) => k.length >= 5).sort((a, b) => a[0] - b[0]);
    if (kills[0]?.[3] === pid) firstBlood++;
    if (kills[0]?.[4] === pid) firstDeath++;
    const mine = kills.find((k) => k[4] === pid);
    if (mine) {
      firstDeathSecs += mine[0];
      firstDeathGames++;
    }
    for (const [secs, , , killer, victim] of kills) {
      if (victim !== pid || !killer || team.get(killer) === p.teamId) continue;
      deaths++;
      if (kills.some((k) => k[3] === pid && k[4] === killer && k[0] > secs && k[0] <= secs + REVENGE_WINDOW)) avenged++;
    }
    const at10 = kills.filter((k) => k[0] <= 600);
    const ours = at10.filter((k) => team.get(k[3]) === p.teamId).length;
    if (at10.length - ours > ours) {
      behind++;
      if (p.stats.win) comebacks++;
    }
    // Running kill lead, counted by whose champion died (executions have no killing champion).
    let lead = 0;
    let low = 0;
    let high = 0;
    for (const k of kills) {
      const side = team.get(k[4]);
      if (side === undefined) continue;
      lead += side === p.teamId ? -1 : 1;
      low = Math.min(low, lead);
      high = Math.max(high, lead);
    }
    if (low <= -BIG_LEAD) {
      wayBehind++;
      if (p.stats.win) bigComebacks++;
    }
    if (high >= BIG_LEAD) {
      wayAhead++;
      if (!p.stats.win) throws++;
    }
    const myKills = kills.filter((k) => k[3] === pid && team.get(k[4]) !== p.teamId).map((k) => k[0]);
    for (let i = 2; i < myKills.length; i++) {
      const secs = myKills[i] - myKills[i - 2];
      if (!triple || secs < triple.secs) triple = { secs, championId: p.championId };
    }
    if (p.stats.win && g.gameDuration > CLUTCH_WINDOW) {
      winKills += myKills.length;
      clutch += myKills.filter((t) => t >= g.gameDuration - CLUTCH_WINDOW).length;
    }
  }
  // Tilt check: the next game of the same session after a loss, against after a win.
  const after = { loss: [] as Mine[], win: [] as Mine[] };
  list.forEach((x, i) => {
    const next = list[i + 1];
    if (next && next.g.gameCreation - x.g.gameCreation <= SESSION_GAP) after[x.p.stats.win ? "win" : "loss"].push(next);
  });
  // Longest run of games on one champion in a row.
  let loyal = { championId: list[0].p.championId, n: 0 };
  let run = 0;
  list.forEach((x, i) => {
    run = i && list[i - 1].p.championId === x.p.championId ? run + 1 : 1;
    if (run > loyal.n) loyal = { championId: x.p.championId, n: run };
  });
  const rateOf = (xs: Mine[]) => (xs.length ? { n: xs.length, rate: xs.filter((x) => x.p.stats.win).length / xs.length } : null);
  const late = list.filter((x) => new Date(x.g.gameCreation).getHours() < 5);
  const lastOfNight = list.filter((x, i) => i === list.length - 1 || list[i + 1].g.gameCreation - x.g.gameCreation > SESSION_GAP);
  const sessions = lastOfNight.length;
  return {
    games: list.length,
    withMap: maps,
    firstBlood: maps ? firstBlood / maps : null,
    firstDeath: maps ? firstDeath / maps : null,
    revenge: deaths ? avenged / deaths : null,
    firstDeathAt: firstDeathGames ? firstDeathSecs / firstDeathGames : null,
    deathless: list.filter((x) => x.p.stats.deaths === 0).length,
    loyal,
    variety: new Set(list.map((x) => x.p.championId)).size,
    lateNight: rateOf(late),
    lastGame: rateOf(lastOfNight),
    sessions,
    gamesPerSession: list.length / Math.max(1, sessions),
    comeback: behind ? { n: behind, rate: comebacks / behind } : null,
    bigComeback: wayBehind ? { n: wayBehind, wins: bigComebacks, rate: bigComebacks / wayBehind } : null,
    throws: wayAhead ? { n: wayAhead, losses: throws, rate: throws / wayAhead } : null,
    tilt: after.loss.length && after.win.length ? { afterLoss: rateOf(after.loss)!, afterWin: rateOf(after.win)! } : null,
    fastestTriple: triple,
    clutch: winKills ? { kills: clutch, rate: clutch / winKills } : null,
  };
}

/** Fun teammate facts (5+ games together): your lucky charm and your jinx (best and worst win rate together), who
 *  out-damages you most often, who wins the kill race against you most, your bodyguard (who most often kills the enemy
 *  that just killed you, within 10 s) and your favourite squad (the same 2+ friends together, 3+ games). */
export function mateFun(games: HistoryGame[], me: string, min = 5) {
  const groups = [...togetherByAlly(games, me)].filter(([, a]) => a.list.length >= min);
  if (!groups.length) return null;
  const rows = groups.map(([key, a]) => {
    let outDmg = 0;
    let outKills = 0;
    let guards = 0;
    let myDeaths = 0;
    for (const { g, p, m } of a.list) {
      const s = m.stats;
      if ((s?.totalDamageDealtToChampions ?? 0) > p.stats.totalDamageDealtToChampions) outDmg++;
      if ((s?.kills ?? 0) > p.stats.kills) outKills++;
      const pid = (p as { participantId?: number }).participantId;
      const mid = (m as { participantId?: number }).participantId;
      if (!Array.isArray(g.killMap) || pid === undefined || mid === undefined) continue;
      for (const [secs, , , killer, victim] of g.killMap) {
        if (victim !== pid || !killer) continue;
        myDeaths++;
        if (g.killMap.some((k) => k[3] === mid && k[4] === killer && k[0] >= secs && k[0] <= secs + 10)) guards++;
      }
    }
    const n = a.list.length;
    return { key, name: a.name, n, w: a.list.filter((x) => x.p.stats.win).length, outDmg: outDmg / n, outKills: outKills / n, guard: myDeaths >= 10 ? guards / myDeaths : null };
  });
  const by = <T,>(f: (r: (typeof rows)[number]) => T | null, desc = true) =>
    rows
      .filter((r) => f(r) !== null)
      .sort((a, b) => (desc ? 1 : -1) * ((f(b) as number) - (f(a) as number)) || b.n - a.n)[0] ?? null;
  // Squads: the friends (5+ games) in each game, as one set, counted when 2+ of them played together.
  const friends = new Set(groups.map(([k]) => k));
  const squads = new Map<string, { names: string[]; n: number; w: number }>();
  for (const { g, p } of mine(games, me)) {
    const keys = g.participants
      .filter((q) => q.puuid !== me && q.teamId === p.teamId)
      .map((q) => {
        const r = q as { riotIdGameName?: string; riotIdTagline?: string };
        return allyKey(r.riotIdGameName, r.riotIdTagline);
      })
      .filter((k): k is string => !!k && friends.has(k))
      .sort();
    if (keys.length < 2) continue;
    const id = keys.join("|");
    const sq = squads.get(id) ?? { names: keys.map((k) => groups.find(([key]) => key === k)![1].name), n: 0, w: 0 };
    sq.n++;
    if (p.stats.win) sq.w++;
    squads.set(id, sq);
  }
  const squad = [...squads.values()].filter((s) => s.n >= 3).sort((a, b) => b.n - a.n)[0] ?? null;
  return {
    lucky: by((r) => r.w / r.n),
    jinx: by((r) => r.w / r.n, false),
    outDamages: by((r) => r.outDmg),
    killRace: by((r) => r.outKills),
    bodyguard: by((r) => r.guard),
    squad,
  };
}

// ---------- one game ----------

/** One saved game in full (Nico 2026-12-10): your stats, augments and items, both
 *  teams (teammates with their Riot ID and stats; the other team champions only, with kills and deaths counted from
 *  the kill list when there is one) and every kill with its time and place. Null when it isn't one of your games. */
export function gameDetail(games: HistoryGame[], me: string, id: number) {
  const g = games.find((x) => (x.gameId ?? x.gameCreation) === id);
  const p = g?.participants.find((q) => q.puuid === me) as (Me & { participantId?: number }) | undefined;
  if (!g || !p?.stats) return null;
  const kills = (g.killMap ?? []).filter((k) => k.length >= 5).sort((a, b) => a[0] - b[0]);
  const counted = (pid: number | undefined, i: 3 | 4) => (pid === undefined || !kills.length ? null : kills.filter((k) => k[i] === pid).length);
  const players = (g.participants as (MateRow & { participantId?: number })[]).map((q) => {
    const own = q.puuid === me;
    const s = q.stats;
    return {
      pid: q.participantId,
      me: own,
      ally: q.teamId === p.teamId,
      championId: q.championId ?? 0,
      name: own ? null : q.riotIdGameName ? (q.riotIdTagline ? `${q.riotIdGameName}#${q.riotIdTagline}` : q.riotIdGameName) : null,
      key: own ? null : allyKey(q.riotIdGameName, q.riotIdTagline),
      kills: s?.kills ?? counted(q.participantId, 3),
      deaths: s?.deaths ?? counted(q.participantId, 4),
      assists: s?.assists ?? null,
      damage: s?.totalDamageDealtToChampions ?? null,
    };
  });
  const team = new Map(players.filter((x) => x.pid !== undefined).map((x) => [x.pid!, x.ally]));
  return {
    id,
    played: g.gameCreation,
    duration: g.gameDuration,
    version: g.gameVersion ?? "",
    win: p.stats.win,
    championId: p.championId,
    stats: p.stats,
    augments: AUGMENT_SLOTS.map((i) => p.stats[`playerAugment${i}`] ?? 0).filter((x) => x > 0),
    items: ITEM_SLOTS.map((i) => p.stats[`item${i}`] ?? 0).filter((x) => x > 0),
    allies: players.filter((x) => x.ally),
    enemies: players.filter((x) => !x.ally),
    /** Every kill: seconds, map x and y, whether your team got it, and whether you got it or died in it. */
    kills: kills.map(([secs, x, y, killer, victim]) => ({ secs, x, y, ours: team.get(killer) ?? !team.get(victim), mine: killer === p.participantId, died: victim === p.participantId })),
  };
}

// ---------- trends (the app's stats window charts, Nico 2026-12-10: one stats page everywhere) ----------
// Same buckets and labels as dashboard/app.js, so the site and the app say the same thing.

type Bar = { label: string; n: number; w: number };
const bar = (label: string, list: Mine[]): Bar => ({ label, n: list.length, w: list.filter((x) => x.p.stats.win).length });

/** Win rate by calendar month ("2026-11"), oldest first. */
export function byMonth(games: HistoryGame[], me: string): (Bar & { key: string })[] {
  const m = new Map<string, Mine[]>();
  for (const x of mine(games, me).sort((a, b) => a.g.gameCreation - b.g.gameCreation)) {
    const d = new Date(x.g.gameCreation);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    m.set(key, [...(m.get(key) ?? []), x]);
  }
  return [...m].map(([key, list]) => ({ key, ...bar(key, list) }));
}

const TREND_SESSION_GAP = 45 * 60 * 1000;
const SESSION_POS: [number, number, string][] = [[1, 1, "Game 1"], [2, 2, "Game 2"], [3, 3, "Game 3"], [4, 5, "Games 4–5"], [6, 1e9, "Game 6 or later"]];
const LENGTHS: [number, number, string][] = [[0, 900, "Under 15 min"], [900, 1080, "15–18 min"], [1080, 1260, "18–21 min"], [1260, 1440, "21–24 min"], [1440, 1e9, "24 min or more"]];
const KP_BANDS: [number, number, string][] = [[0, 0.5, "Under 50%"], [0.5, 0.6, "50–60%"], [0.6, 0.7, "60–70%"], [0.7, 0.8, "70–80%"], [0.8, 9, "80% or more"]];
const DMG_BANDS: [number, number, string][] = [[0, 0.15, "Under 15%"], [0.15, 0.2, "15–20%"], [0.2, 0.25, "20–25%"], [0.25, 0.3, "25–30%"], [0.3, 9, "30% or more"]];

/** Your team's kills and damage in a game, from the teammates' saved stats; null when they weren't saved. */
function teamTotals({ g, p }: Mine) {
  const team = g.participants.filter((q) => q.teamId === p.teamId && q.stats);
  if (team.length < 2) return null;
  return { kills: team.reduce((s, q) => s + (q.stats?.kills ?? 0), 0), damage: team.reduce((s, q) => s + (q.stats?.totalDamageDealtToChampions ?? 0), 0) };
}

/** Win rate split by when you play (3-hour slots, weekdays Monday first), where a game sits in its session (breaks
 *  under 45 minutes), right after a win or a loss, game length, kill participation and your share of team damage. */
export function trends(games: HistoryGame[], me: string) {
  const list = mine(games, me).sort((a, b) => a.g.gameCreation - b.g.gameCreation);
  const pos = new Map<Mine, { n: number; prev: Mine | null }>();
  let prev: Mine | null = null;
  let n = 0;
  let sessions = 0;
  for (const x of list) {
    const same = prev && x.g.gameCreation - (prev.g.gameCreation + prev.g.gameDuration * 1000) <= TREND_SESSION_GAP;
    n = same ? n + 1 : 1;
    if (!same) sessions++;
    pos.set(x, { n, prev: same ? prev : null });
    prev = x;
  }
  const bands = (defs: [number, number, string][], f: (x: Mine) => number | null) =>
    defs.map(([lo, hi, label]) =>
      bar(
        label,
        list.filter((x) => {
          const v = f(x);
          return v !== null && v >= lo && v < hi;
        }),
      ),
    );
  return {
    hours: [0, 3, 6, 9, 12, 15, 18, 21].map((h) => ({ h, ...bar(String(h), list.filter((x) => Math.floor(new Date(x.g.gameCreation).getHours() / 3) * 3 === h)) })),
    days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ d, ...bar(String(d), list.filter((x) => (new Date(x.g.gameCreation).getDay() + 6) % 7 === d)) })),
    sessions,
    perSession: list.length / Math.max(1, sessions),
    session: SESSION_POS.map(([lo, hi, label]) => bar(label, list.filter((x) => pos.get(x)!.n >= lo && pos.get(x)!.n <= hi))),
    after: [bar("After a win", list.filter((x) => pos.get(x)!.prev?.p.stats.win === true)), bar("After a loss", list.filter((x) => pos.get(x)!.prev?.p.stats.win === false))],
    length: bands(LENGTHS, (x) => (x.g.gameDuration > 0 ? x.g.gameDuration : null)),
    kp: bands(KP_BANDS, (x) => {
      const t = teamTotals(x);
      return t && t.kills > 0 ? (x.p.stats.kills + x.p.stats.assists) / t.kills : null;
    }),
    damageShare: bands(DMG_BANDS, (x) => {
      const t = teamTotals(x);
      return t && t.damage > 0 ? x.p.stats.totalDamageDealtToChampions / t.damage : null;
    }),
  };
}

/** Champions on the other team (or yours, `side`), with your record and DeepScore against (or with) each. */
export function champsFaced(games: HistoryGame[], me: string, side: "enemy" | "ally") {
  const all = mine(games, me);
  if (!all.length) return [];
  const m = new Map<number, { n: number; w: number }>();
  for (const x of all)
    for (const id of new Set(x.g.participants.filter((q) => q.puuid !== me && q.championId && (q.teamId === x.p.teamId) === (side === "ally")).map((q) => q.championId!))) {
      const c = m.get(id) ?? { n: 0, w: 0 };
      c.n++;
      if (x.p.stats.win) c.w++;
      m.set(id, c);
    }
  const rows = [...m].map(([id, c]) => ({ id, ...c }));
  const scores = personalScores(rows, all.filter((x) => x.p.stats.win).length / all.length);
  return rows.map((r, i) => ({ ...r, deepScore: scores[i].deepScore, edge: scores[i].edge }));
}

/** Every augment you took across all champions, with your DeepScore for each and the champions you took it on. */
export function augmentsTaken(games: HistoryGame[], me: string) {
  const all = mine(games, me);
  if (!all.length) return [];
  const m = new Map<number, { n: number; w: number; champs: Map<number, number> }>();
  for (const x of all)
    for (const id of new Set(AUGMENT_SLOTS.map((i) => x.p.stats[`playerAugment${i}`] ?? 0).filter((a) => a > 0))) {
      const c = m.get(id) ?? { n: 0, w: 0, champs: new Map() };
      c.n++;
      if (x.p.stats.win) c.w++;
      c.champs.set(x.p.championId, (c.champs.get(x.p.championId) ?? 0) + 1);
      m.set(id, c);
    }
  const rows = [...m].map(([id, c]) => ({ id, n: c.n, w: c.w, champs: [...c.champs].sort((a, b) => b[1] - a[1]).map(([cid]) => cid) }));
  const scores = personalScores(rows, all.filter((x) => x.p.stats.win).length / all.length);
  return rows.map((r, i) => ({ ...r, deepScore: scores[i].deepScore, edge: scores[i].edge }));
}

/** Pairs of augments you held together (`min`+ games), with your DeepScore for each pair. */
export function augmentPairs(games: HistoryGame[], me: string, min = 3) {
  const all = mine(games, me);
  if (!all.length) return [];
  const m = new Map<string, { a: number; b: number; n: number; w: number }>();
  for (const x of all) {
    const a = [...new Set(AUGMENT_SLOTS.map((i) => x.p.stats[`playerAugment${i}`] ?? 0).filter((id) => id > 0))].sort((p, q) => p - q);
    for (let i = 0; i < a.length; i++)
      for (let j = i + 1; j < a.length; j++) {
        const k = `${a[i]}-${a[j]}`;
        const r = m.get(k) ?? { a: a[i], b: a[j], n: 0, w: 0 };
        r.n++;
        if (x.p.stats.win) r.w++;
        m.set(k, r);
      }
  }
  const rows = [...m.values()].filter((r) => r.n >= min);
  const scores = personalScores(rows, all.filter((x) => x.p.stats.win).length / all.length);
  return rows.map((r, i) => ({ ...r, deepScore: scores[i].deepScore, edge: scores[i].edge }));
}

const CURVE: [number, number, string][] = [[1, 5, "Games 1–5"], [6, 10, "6–10"], [11, 20, "11–20"], [21, 1e9, "21+"]];
export const CURVE_LABELS = CURVE.map((c) => c[2]);

/** How you got better on each champion you played 10+ times: win rate over your games 1–5, 6–10, 11–20 and 21+ on
 *  it, and the change from the first span to the last. */
export function learningCurve(games: HistoryGame[], me: string) {
  const by = new Map<number, Mine[]>();
  for (const x of mine(games, me).sort((a, b) => a.g.gameCreation - b.g.gameCreation)) by.set(x.p.championId, [...(by.get(x.p.championId) ?? []), x]);
  return [...by]
    .filter(([, l]) => l.length >= 10)
    .map(([id, l]) => {
      const spans = CURVE.map(([lo, hi]) => l.slice(lo - 1, hi));
      const rate = (s: Mine[]) => (s.length ? s.filter((x) => x.p.stats.win).length / s.length : null);
      const filled = spans.filter((s) => s.length);
      return { id, n: l.length, spans: spans.map((s) => ({ n: s.length, rate: rate(s) })), change: rate(filled[filled.length - 1])! - rate(spans[0])! };
    });
}

/** Where you got kills and died over all your games (map x and y in game units). */
export function killSpots(games: HistoryGame[], me: string) {
  const kills: [number, number][] = [];
  const deaths: [number, number][] = [];
  let games_ = 0;
  for (const { g, p } of mine(games, me)) {
    const pid = (p as { participantId?: number }).participantId;
    if (!Array.isArray(g.killMap) || pid === undefined) continue;
    games_++;
    for (const [, x, y, killer, victim] of g.killMap) {
      if (killer === pid) kills.push([x, y]);
      if (victim === pid) deaths.push([x, y]);
    }
  }
  return { games: games_, kills, deaths };
}

/** Your current streak (wins or losses in a row, newest first). */
export function currentStreak(games: HistoryGame[], me: string) {
  const list = mine(games, me).sort(newestFirst);
  if (!list.length) return null;
  const win = list[0].p.stats.win;
  let n = 0;
  for (const x of list) {
    if (x.p.stats.win !== win) break;
    n++;
  }
  return { win, n };
}

// ---------- visuals ----------

/** Games and wins per local calendar day ("2026-12-10"), for the activity calendar. */
export function byDay(games: HistoryGame[], me: string) {
  const m = new Map<string, { n: number; w: number }>();
  for (const x of mine(games, me)) {
    const d = new Date(x.g.gameCreation);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const c = m.get(key) ?? { n: 0, w: 0 };
    c.n++;
    if (x.p.stats.win) c.w++;
    m.set(key, c);
  }
  return m;
}

export const PLAYSTYLE_AXES = ["Kills", "Assists", "Damage", "Damage taken", "Healing", "Survival"] as const;

/** How one champion plays against your average over all champions, per minute: kills, assists, damage, damage
 *  taken, healing and survival (fewer deaths). 1 is your average; each axis is capped at 2. */
export function playstyle(games: HistoryGame[], me: string, championId: number) {
  const all = mine(games, me);
  const on = all.filter((x) => x.p.championId === championId);
  if (on.length < 3) return null;
  const per = (list: Mine[]) => {
    const mins = list.reduce((s, x) => s + x.g.gameDuration, 0) / 60 || 1;
    const sum = (f: (s: MyStats) => number) => list.reduce((t, x) => t + f(x.p.stats), 0) / mins;
    return [sum((s) => s.kills), sum((s) => s.assists), sum((s) => s.totalDamageDealtToChampions), sum((s) => s.totalDamageTaken ?? 0), sum((s) => s.totalHeal ?? 0), 1 / Math.max(0.05, sum((s) => s.deaths))];
  };
  const base = per(all);
  const mineNow = per(on);
  return PLAYSTYLE_AXES.map((label, i) => ({ label, value: base[i] > 0 ? Math.min(2, mineNow[i] / base[i]) : 1 }));
}

/** Every champion in your games other than yours, on either team: how often it showed up and how its team did. */
export function lobbyChamps(games: HistoryGame[], me: string) {
  const all = mine(games, me);
  const m = new Map<number, { n: number; w: number }>();
  for (const x of all)
    for (const q of x.g.participants) {
      if (q.puuid === me || !q.championId || q.teamId === undefined) continue;
      const c = m.get(q.championId) ?? { n: 0, w: 0 };
      c.n++;
      if ((q.teamId === x.p.teamId) === x.p.stats.win) c.w++;
      m.set(q.championId, c);
    }
  const rows = [...m].map(([id, c]) => ({ id, ...c, seen: c.n / Math.max(1, all.length) }));
  const scores = personalScores(rows, 0.5);
  return rows.map((r, i) => ({ ...r, deepScore: scores[i].deepScore, edge: scores[i].edge }));
}
