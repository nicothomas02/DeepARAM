import type { LeaderChecks, LeaderRow, Peak, PeakFrom, Piece } from "@/components/SimLeaderboards";

// The Simulator's leaderboards as sent to the browser (/data/sim-leaderboards.json, loaded when the Simulator's
// Leaderboards tab opens). Every item and augment is listed once and each champion's builds once; the rows point
// into those lists. Written out in full (a name, icon and link on every piece of every build, twice: in the HTML and
// in the page's own data) the boards made their page about 115 kB compressed; packed, they are about 30 kB, fetched
// only when the tab opens.

/** Each stat, in tab order: its key in leaderboards.json, the tab's label and whether it has a peak (a search). */
export const LEADER_STATS = [
  { key: "dps", tab: "damage", label: "Damage", peak: true },
  { key: "damage_taken", tab: "taken", label: "Damage taken", peak: true },
  { key: "damage_mitigated", tab: "mitigated", label: "Damage mitigated", peak: true },
  { key: "healing", tab: "healing", label: "Healing", peak: true },
  { key: "shielding", tab: "shields", label: "Shields", peak: true },
  { key: "ally_heal_shield", tab: "allies", label: "Heals and shields for allies", peak: false },
  { key: "cc_seconds", tab: "cc", label: "Crowd control", peak: true },
  { key: "time_alive", tab: "alive", label: "Time alive", peak: false },
] as const;

/** A piece: [id, name, icon, page or 0]. */
export type PackedPiece = [number, string, string, string | 0];
/** A build: its items and augments as places in the piece lists. */
export type PackedBuild = [number[], number[]];
/** A peak or best case: [number, build (a place in the row's builds), how it was found]. */
export type PackedPeak = [number, number, PeakFrom];
export type PackedRow = {
  c: string;
  r: string;
  /** One number per LEADER_STATS entry, in its order. */
  s: number[];
  /** Its builds; the first is its players' most common. */
  b: PackedBuild[];
  p: Record<string, PackedPeak>;
  x: Record<string, PackedPeak>;
};
export type PackedBoards = {
  patch: string | null;
  checks: LeaderChecks;
  items: PackedPiece[];
  augments: PackedPiece[];
  rows: PackedRow[];
};

export type Boards = { rows: LeaderRow[]; checks: LeaderChecks; patch: string | null };

/** The packed boards back to one full row per champion, as the tables read them. */
export function unpackBoards(d: PackedBoards): Boards {
  const piece = ([id, name, icon, href]: PackedPiece): Piece => ({ id, name, icon, href: href || null });
  const items = d.items.map(piece);
  const augments = d.augments.map(piece);
  const rows = d.rows.map((r): LeaderRow => {
    const builds = r.b.map(([it, au]) => ({ items: it.map((i) => items[i]), augments: au.map((a) => augments[a]) }));
    const peaks = (m: Record<string, PackedPeak>) =>
      Object.fromEntries(Object.entries(m).map(([k, [v, b, from]]): [string, Peak] => [k, { v, from, ...(builds[b] ?? builds[0]) }]));
    return {
      champion: r.c,
      role: r.r,
      stats: Object.fromEntries(LEADER_STATS.map(({ key }, i) => [key, r.s[i] ?? 0])),
      items: builds[0]?.items ?? [],
      augments: builds[0]?.augments ?? [],
      peak: peaks(r.p),
      best: peaks(r.x),
    };
  });
  return { rows, checks: d.checks, patch: d.patch };
}

let loading: Promise<Boards> | null = null;
/** Fetches the boards once per page view (the tab's code and its data load side by side); a failure can be retried. */
export function loadBoards(): Promise<Boards> {
  loading ??= fetch("/data/sim-leaderboards.json")
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((d: PackedBoards) => (d.checks && d.rows.length ? unpackBoards(d) : Promise.reject("empty")))
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}
