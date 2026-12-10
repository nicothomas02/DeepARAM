import "server-only";
import { MIN_GAMES } from "./card-score";
import { readRepoJson } from "./repo-data";

// Real game counts straight from the AramHex files (data/aramhex/patches/<latest>/, written by fetch.py), for the
// tabs the 101 feed never covered: Weapon of Destiny's first item and the Pentakill Empowers.

/** One of the latest AramHex patch's files, or null before the first fetch. */
export function aramhexLatest<T>(name: string): T | null {
  const latest = readRepoJson<{ latest: string }>("data/aramhex/patches/index.json")?.latest;
  return latest ? readRepoJson<T>(`data/aramhex/patches/${latest}/${name}.json`) : null;
}

/** The latest AramHex patch, as fetch.py names it ("16.23"). */
export const aramhexPatch = () => readRepoJson<{ latest: string }>("data/aramhex/patches/index.json")?.latest ?? null;

export type Count = { games: number; wins: number; /** Expected win rate for these games (their champions' average). */ base: number };

/**
 * Win rate above expectation for each row, shrunk toward the rows' average by how many games it has (empirical
 * Bayes: the spread between rows beyond what sampling explains decides how far a row's own number is trusted).
 * The same idea as the card's DeepScore shrink (lib/card-score.ts scoreRows), on lifts so champions of different
 * strength compare fairly.
 */
export function shrunkLifts(rows: Count[]): number[] {
  const ok = rows.filter((r) => r.games > 0);
  if (!ok.length) return rows.map(() => 0);
  const lift = (r: Count) => (r.games ? r.wins / r.games - r.base : 0);
  const v = (r: Count) => Math.max(1e-4, r.base * (1 - r.base)) / Math.max(1, r.games);
  const n = ok.reduce((t, r) => t + r.games, 0);
  const mean = ok.reduce((t, r) => t + r.games * lift(r), 0) / n;
  const spread = ok.reduce((t, r) => t + r.games * (lift(r) - mean) ** 2, 0) / n;
  const noise = ok.reduce((t, r) => t + r.games * v(r), 0) / n;
  const tau2 = Math.max(1e-6, spread - noise);
  return rows.map((r) => (r.games ? mean + (tau2 / (tau2 + v(r))) * (lift(r) - mean) : mean));
}

/** Options in DeepScore order: those with MIN_GAMES real games first (else the most played alone may lead, so a tiny
 *  sample can't win; lib/card-score.ts canLead), each group by shrunk lift. Weapon of Destiny and Pentakill picks (Nico 2026-12-06). */
export function byDeepScore<T extends { games: number; lift: number }>(opts: T[], lift: (o: T) => number = (o) => o.lift): T[] {
  const lead = mayLead(opts);
  return [...opts].sort((a, b) => Number(lead(b)) - Number(lead(a)) || lift(b) - lift(a));
}

/** Which options may lead: MIN_GAMES real games, else only the most played. */
export function mayLead<T extends { games: number }>(opts: T[]): (o: T) => boolean {
  const most = opts.reduce<T | null>((a, b) => (!a || b.games > a.games ? b : a), null);
  return opts.some((o) => o.games >= MIN_GAMES) ? (o) => o.games >= MIN_GAMES : (o) => o === most;
}
