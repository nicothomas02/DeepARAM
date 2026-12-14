import "server-only";
import { d1 } from "./env";

// Games players chose to share from My Stats, kept without names or account ids so the site can build
// stats across everyone's games (matchups, augment combos, objectives, team comps). Each game is stored
// once however many of its players share it. A sharer is recorded only as a salted hash, so they can
// stop sharing and remove what they sent.

const n = (v: unknown, max = 1e9) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(max, Math.round(Number(v)))) : 0);
const ids = (v: unknown, len: number) => (Array.isArray(v) ? v.slice(0, len).map((x) => n(x, 1e7)).filter(Boolean) : []);
// Per-minute totals (gold, experience) from the game's timeline; up to 90 minutes.
const perMinute = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, 90).map((x) => n(x, max)) : []);

export type SharedPlayer = {
  team: number; champ: number; win: boolean; k: number; d: number; a: number;
  dmg: number; taken: number; heal: number; gold: number; cs: number; level: number;
  multi: number[]; spree: number; augs: number[]; items: number[]; spells: number[]; styles: number[]; perks: number[];
  goldMin?: number[]; xpMin?: number[]; // games shared before these were added have none
};
export type SharedTeam = { id: number; win: boolean; towers: number; inhibs: number; firstBlood: boolean; firstTower: boolean };
export type SharedGame = { patch: string; queue: number; played: string; duration: number; teams: SharedTeam[]; players: SharedPlayer[] };

/** The sharer's augment cards as their app read them, in order: [game seconds, champion level, card ids left to
 *  right]; a reroll is the next read with one card changed (desktop app, sharers who agreed to it, Nico 2026-11-28). */
export type OfferRead = [number, number, number[]];

/** Up to 60 reads of 2-4 cards each; anything else is dropped. */
export function cleanOffers(v: unknown): OfferRead[] | null {
  if (!Array.isArray(v)) return null;
  const out = v.slice(0, 60).flatMap((x): OfferRead[] => {
    if (!Array.isArray(x) || x.length !== 3 || !Array.isArray(x[2])) return [];
    const cards = ids(x[2], 4);
    return cards.length >= 2 && cards.length === x[2].length ? [[n(x[0], 7200), n(x[1], 30), cards]] : [];
  });
  return out.length ? out : null;
}

/** Whether a game's card reads can be its sharer's: at least one of the sharer's final augments was on a card they
 *  read (every pick is a card that was offered). Reads with none of them were another game's: the app matched reads to
 *  the game that started nearest in time, so one game's reads went with two shared games (3 of the first 91 rows).
 *  A sharer with no augments recorded passes, so nothing valid is dropped for lack of a check. */
export function offersFitGame(offers: OfferRead[], augs: number[]): boolean {
  if (!augs.length) return true;
  const seen = new Set(offers.flatMap((r) => r[2]));
  return augs.some((a) => seen.has(a));
}

/** The game's key, its cleaned record and which player is the sharer (`me`, an index into players, only from apps
 * whose sharer agreed to it) with their augment card reads (`offers`, only with `me`), or null if it doesn't look like
 * a real game. */
export async function cleanGame(raw: unknown): Promise<{ key: string; game: SharedGame; me: number | null; offers: OfferRead[] | null } | null> {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = String(r.id ?? "");
  const platform = String(r.platform ?? "").toLowerCase();
  const patch = String(r.patch ?? "");
  const played = String(r.played ?? "");
  if (!/^\d{5,15}$/.test(id) || !/^[a-z0-9]{2,6}$/.test(platform) || !/^\d{1,2}\.\d{1,2}$/.test(patch) || !/^\d{4}-\d{2}-\d{2}$/.test(played)) return null;
  const players = (Array.isArray(r.players) ? r.players : []).slice(0, 10).map((x) => {
    const p = (x ?? {}) as Record<string, unknown>;
    return {
      team: n(p.team, 300), champ: n(p.champ, 100000), win: p.win === true,
      k: n(p.k, 200), d: n(p.d, 200), a: n(p.a, 300), dmg: n(p.dmg), taken: n(p.taken), heal: n(p.heal),
      gold: n(p.gold), cs: n(p.cs, 5000), level: n(p.level, 30), multi: ids(p.multi, 4), spree: n(p.spree, 200),
      augs: ids(p.augs, 6), items: ids(p.items, 7), spells: ids(p.spells, 2), styles: ids(p.styles, 2), perks: ids(p.perks, 6),
      goldMin: perMinute(p.goldMin, 500_000), xpMin: perMinute(p.xpMin, 500_000),
    };
  });
  if (players.length < 2 || players.some((p) => !p.champ)) return null;
  const teams = (Array.isArray(r.teams) ? r.teams : []).slice(0, 2).map((x) => {
    const t = (x ?? {}) as Record<string, unknown>;
    return { id: n(t.id, 300), win: t.win === true, towers: n(t.towers, 20), inhibs: n(t.inhibs, 20), firstBlood: t.firstBlood === true, firstTower: t.firstTower === true };
  });
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${platform}:${id}`));
  const key = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const me = Number.isInteger(r.me) && (r.me as number) >= 0 && (r.me as number) < players.length ? (r.me as number) : null;
  const read = me === null ? null : cleanOffers(r.offers);
  // the game is kept either way; only reads that can't be this sharer's are left out
  const offers = read && me !== null && offersFitGame(read, players[me].augs) ? read : null;
  return { key, game: { patch, queue: n(r.queue, 100000), played, duration: n(r.duration, 36000), teams, players }, me, offers };
}

const db = () => {
  const g = d1("GAMES");
  if (!g) throw new Error("storage unavailable");
  return g;
};

async function sharerId(puuid: string) {
  const salt = (await db().prepare("SELECT v FROM meta WHERE k = 'salt'").bind().first<{ v: string }>())?.v ?? "";
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${puuid}`));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function shareGames(puuid: string, games: { key: string; game: SharedGame; me?: number | null; offers?: OfferRead[] | null }[]) {
  const sharer = await sharerId(puuid);
  const g = db();
  const stmts = games.flatMap(({ key, game }) => [
    g.prepare("INSERT OR IGNORE INTO games (game_key, patch, queue, played, duration, data) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(key, game.patch, game.queue, game.played, game.duration, JSON.stringify(game)),
    g.prepare("INSERT OR IGNORE INTO sharers (game_key, sharer) VALUES (?, ?)").bind(key, sharer),
  ]);
  if (stmts.length) await g.batch(stmts);
  // Which player the sharer was is kept with their own share row (a game is stored once for all its sharers), so it
  // goes when they stop sharing. Kept apart so a database without the slot column still takes the games.
  const seats = games.filter((x) => x.me != null).map(({ key, me }) => g.prepare("UPDATE sharers SET slot = ? WHERE game_key = ? AND sharer = ?").bind(me, key, sharer));
  if (seats.length) await g.batch(seats).catch(() => undefined);
  // The sharer's augment card reads, on the same row, so they go when the sharer stops sharing too.
  const cards = games.filter((x) => x.me != null && x.offers?.length)
    .map(({ key, offers }) => g.prepare("UPDATE sharers SET offers = ? WHERE game_key = ? AND sharer = ?").bind(JSON.stringify(offers), key, sharer));
  if (cards.length) await g.batch(cards).catch(() => undefined);
  return sharedCount(puuid, sharer);
}

export async function sharedCount(puuid: string, sharer?: string) {
  const s = sharer ?? (await sharerId(puuid));
  return (await db().prepare("SELECT count(*) AS n FROM sharers WHERE sharer = ?").bind(s).first<{ n: number }>())?.n ?? 0;
}

/** Moves a player's shares from their account to the app's random key (one-time, when an app switches to the key). */
export async function relinkSharer(puuid: string, key: string) {
  const from = await sharerId(puuid);
  const to = await sharerId(`key:${key}`);
  const g = db();
  await g.batch([
    g.prepare("INSERT OR IGNORE INTO sharers (game_key, sharer) SELECT game_key, ? FROM sharers WHERE sharer = ?").bind(to, from),
    g.prepare("DELETE FROM sharers WHERE sharer = ?").bind(from),
  ]);
  return sharedCount(`key:${key}`, to);
}

/** Removes this player's link to every game; games nobody else shared go too. */
export async function unshareGames(puuid: string) {
  const sharer = await sharerId(puuid);
  const g = db();
  await g.batch([
    g.prepare("DELETE FROM games WHERE game_key IN (SELECT game_key FROM sharers WHERE sharer = ?) AND game_key NOT IN (SELECT game_key FROM sharers WHERE sharer <> ?)").bind(sharer, sharer),
    g.prepare("DELETE FROM sharers WHERE sharer = ?").bind(sharer),
  ]);
}

/** How many shared games the site holds, in all and on one patch (Home's counts). */
export async function sharedTotals(patch: string | null) {
  const row = await db()
    .prepare("SELECT count(*) AS n, sum(CASE WHEN patch = ? THEN 1 ELSE 0 END) AS p FROM games")
    .bind(patch ?? "")
    .first<{ n: number; p: number | null }>();
  return { all: row?.n ?? 0, patch: row?.p ?? 0 };
}

/** One player's line in a shared game, measured the way the desktop app measures the player's own trends
 *  (src-tauri/src/sharing.rs own_line): shares of their team, so long and short games compare. */
export type CompareLine = { champ: number; dmg: number; taken: number; kp: number; d10: number };

export function compareLines(game: SharedGame): CompareLine[] {
  const mins = game.duration / 60;
  if (mins < 1) return [];
  const teams = new Map<number, SharedPlayer[]>();
  for (const p of game.players) teams.set(p.team, [...(teams.get(p.team) ?? []), p]);
  return game.players.flatMap((p) => {
    const mates = teams.get(p.team) ?? [];
    const sum = (f: (x: SharedPlayer) => number) => mates.reduce((a, x) => a + f(x), 0);
    const dmg = sum((x) => x.dmg), taken = sum((x) => x.taken), kills = sum((x) => x.k);
    if (!p.champ || !dmg || !taken) return [];
    return [{ champ: p.champ, dmg: p.dmg / dmg, taken: p.taken / taken, kp: kills ? Math.min(1, (p.k + p.a) / kills) : 0, d10: p.d / (mins / 10) }];
  });
}

/** Fewest players on a champion before its typical line is shown. */
export const COMPARE_MIN = 15;
const quart = (xs: number[]): [number, number, number] => {
  const v = [...xs].sort((a, b) => a - b);
  const at = (q: number) => {
    const i = (v.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return Math.round((v[lo] + (v[hi] - v[lo]) * (i - lo)) * 1000) / 1000;
  };
  return [at(0.25), at(0.5), at(0.75)];
};
export type CompareRow = { n: number; dmg: [number, number, number]; taken: [number, number, number]; kp: [number, number, number]; d10: [number, number, number] };

/** Typical lines per champion (quartiles) across every player in the shared games, for sharers' "How you compare"
 *  in the desktop app's review (Nico 2026-12-14, "make sharing worth turning on"). Champions with fewer than
 *  COMPARE_MIN players report only their count, so the app can say how far off they are. No single game or player
 *  is ever returned. Games any sharer in meta 'private_sharers' sent are left out (site rule: nothing from the
 *  owner's own games on public surfaces). */
export function compareTable(lines: CompareLine[]): Record<number, CompareRow | { n: number }> {
  const by = new Map<number, CompareLine[]>();
  for (const l of lines) by.set(l.champ, [...(by.get(l.champ) ?? []), l]);
  const out: Record<number, CompareRow | { n: number }> = {};
  for (const [champ, ls] of by) {
    out[champ] = ls.length < COMPARE_MIN ? { n: ls.length } : {
      n: ls.length, dmg: quart(ls.map((l) => l.dmg)), taken: quart(ls.map((l) => l.taken)), kp: quart(ls.map((l) => l.kp)), d10: quart(ls.map((l) => l.d10)),
    };
  }
  return out;
}

export async function sharedCompare() {
  const g = db();
  const hidden = ((await g.prepare("SELECT v FROM meta WHERE k = 'private_sharers'").bind().first<{ v: string }>())?.v ?? "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  const holes = hidden.map(() => "?").join(",");
  const sql = hidden.length
    ? `SELECT data FROM games WHERE game_key NOT IN (SELECT game_key FROM sharers WHERE sharer IN (${holes}))`
    : "SELECT data FROM games";
  const rows = (await g.prepare(sql).bind(...hidden).all<{ data: string }>()).results ?? [];
  const lines = rows.flatMap((r) => {
    try {
      return compareLines(JSON.parse(r.data) as SharedGame);
    } catch {
      return [];
    }
  });
  return { games: rows.length, min: COMPARE_MIN, champs: compareTable(lines) };
}
