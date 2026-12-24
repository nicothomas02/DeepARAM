import "server-only";
import championNames from "@/data/champion-names.json";
import championIds from "@/data/champion-ids.json";
import { liveWithChange } from "./champions";
import { grade, lowerBound } from "./deepscore";
import { readRepoJson } from "./repo-data";

// The Tier List's Full teams view (?cview=teams): the strongest five-champion teams, projected from each champion's own
// results plus the ten pair synergies inside the team (data/estimates/teams.py, refreshed daily). No game data records
// whole teams, so every row is projected. Checked on data: pair synergy carries over 95% from one patch to the next,
// and pairs add up on average. Assumed, and can't be checked: that the ten pairs still add up for a full team; summing
// them likely overstates the top teams, so the page shows ranks and where a team's strength comes from, never a
// projected win rate (Nico, 2026-11-24, "even if it's mostly projected"; sanity rule).

type Team = {
  champions: number[];
  names: string[];
  projected_win_rate: number;
  from_champions: number;
  synergy_pts: number;
  pairs_known: number;
  best_pairs?: [string, string][];
};
type TeamsFile = { teams: Team[] };

export type TeamRow = {
  /** Champion aliases ("TwistedFate"), strongest first. */
  champions: string[];
  /** English display names by alias, for the champions in this row. */
  english: Record<string, string>;
  /** Share of the team's projected edge that comes from the five champions themselves, 0 to 1; the rest is synergy. */
  fromChampions: number;
  /** Pair synergies known out of the team's ten pairs. */
  pairsKnown: number;
  /** The team's strongest pair, when known. */
  bestPair: [string, string] | null;
};

/** The strongest teams by data alone. No champion is in more than 3 teams of the list (teams.py MAX_PER_CHAMPION), so
 *  the list isn't one champion plus four others. The file's frontline_teams list isn't shown since 2026-12-11 (Nico:
 *  the main list already holds frontliners). */
export function fullTeams(): { data: TeamRow[] } {
  const file = readRepoJson<TeamsFile>("data/estimates/teams.json");
  return { data: toRows(file?.teams) };
}

function toRows(teams: Team[] | undefined): TeamRow[] {
  return (teams ?? []).flatMap((t) => {
    const own = (t.from_champions - 0.5) * 100;
    const total = own + t.synergy_pts;
    if (!(total > 0) || t.names.length !== 5) return [];
    return [
      {
        champions: t.names,
        english: Object.fromEntries(t.names.map((a) => [a, (championNames as Record<string, string>)[a] ?? a])),
        fromChampions: Math.min(1, Math.max(0, own / total)),
        pairsKnown: t.pairs_known,
        bestPair: t.best_pairs?.[0] ?? null,
      },
    ];
  });
}

/** One team shape from real games (data/estimates/team_shapes.py): frontliners (0, 1 or 2+), a Marksman or not, a
 *  Controller or not, and how teams built that way did. Only shapes with the script's MIN_GAMES team-games are listed.
 *  deepScore/tier/edge: the shape's DeepScore against the other listed shapes (lib/deepscore.ts grade). */
export type TeamShape = {
  frontline: number;
  marksman: boolean;
  controller: boolean;
  games: number;
  winRate: number;
  range: number;
  deepScore: number;
  tier: string;
  edge: number;
  /** The most popular five champions built this way (popularFive), for its Simulate button; empty when none fit. */
  popular: string[];
  /** English display names of those five, by alias. */
  english: Record<string, string>;
};

/** Team shapes, best DeepScore first (Nico 2026-12-06: DeepScore is the default order, popularity and win rate stay a
 *  click away). The score is the site's confidence step (lib/deepscore.ts lowerBound): each shape's win rate pulled
 *  toward the listed shapes' average with MIN_GAMES pseudo-games, then one typical miss below, so a 138-game shape
 *  that won 55% no longer outranks a 546-game shape that won 54%. */
export function teamShapes(): { shapes: TeamShape[]; teams: number; minGames: number } {
  type File = { teams: number; min_games: number; shapes: { frontline: number; marksman: boolean; controller: boolean; games: number; win_rate: number; range95: number }[] };
  const file = readRepoJson<File>("data/estimates/team_shapes.json");
  const raw = file?.shapes ?? [];
  const total = raw.reduce((a, s) => a + s.games, 0);
  const mean = total ? raw.reduce((a, s) => a + s.win_rate * s.games, 0) / total : 0.5;
  const prior = file?.min_games ?? 0;
  const scores = raw.map((s) => lowerBound(s.win_rate, s.games, mean, prior));
  const graded = grade(scores);
  const shapes = raw
    .map((s, i) => ({
      frontline: s.frontline,
      marksman: s.marksman,
      controller: s.controller,
      games: s.games,
      winRate: s.win_rate,
      range: s.range95,
      ...graded[i],
      score: scores[i],
      popular: popularFive(s),
    }))
    .map((s) => ({ ...s, english: Object.fromEntries(s.popular.map((a) => [a, (championNames as Record<string, string>)[a] ?? a])) }))
    .sort((a, b) => b.score - a.score)
    .map(({ score, ...s }) => (void score, s));
  return { shapes, teams: file?.teams ?? 0, minGames: file?.min_games ?? 0 };
}

type Tags = { champions: Record<string, { id: number; classes?: string[]; subclasses?: string[] }> };
type Role = { front: boolean; marksman: boolean; controller: boolean };
/** A champion's part in a team shape, the way data/estimates/team_shapes.py reads champions/tags.json: a frontliner is
 *  a Tank (first class) or a Vanguard, Warden or Juggernaut; a Marksman by first class; a Controller is an Enchanter
 *  or a Catcher. */
export function shapeRole(c: { classes?: string[]; subclasses?: string[] }): Role {
  const sub = c.subclasses ?? [];
  return {
    front: c.classes?.[0] === "Tank" || sub.some((x) => x === "Vanguard" || x === "Warden" || x === "Juggernaut"),
    marksman: c.classes?.[0] === "Marksman",
    controller: sub.some((x) => x === "Enchanter" || x === "Catcher"),
  };
}

/** The five most popular champions that make a team of this shape (Nico 2026-12-23, the shapes' Simulate button): the
 *  five whose live pick rates (the Tier List's own) add up highest among the teams that fit it exactly. Real data, no
 *  hand list: no game records which five-champion teams of a shape are played most, so the five most picked that fit
 *  stand in for it. Most picked first; empty when no five fit.
 *  Each class is capped at the shape's own count (Nico 2026-12-23: it could pick three marksmen): one Marksman and one
 *  Controller when the shape has one, none when it doesn't, and exactly that many frontliners (2 for "2 or more").
 *  team_shapes.json has no class counts, so the caps are the shape's own; a count over the same game archive agrees:
 *  1 Marksman is the usual number in every shape with one (59-73% of those teams), 1 Controller (66-88%), and 2
 *  frontliners in "2 or more" teams (77-94%). */
export function popularFive(
  shape: { frontline: number; marksman: boolean; controller: boolean },
  pool?: { alias: string; pick: number; role: Role }[],
): string[] {
  const list = pool ?? shapePool();
  const cap = { f: shape.frontline, m: +shape.marksman, c: +shape.controller };
  // Best sum of pick rates for each state: champions taken (0-5), frontliners, marksmen, controllers taken so far.
  type Best = { sum: number; picks: number[] };
  const key = (n: number, f: number, m: number, c: number) => `${n}${f}${m}${c}`;
  let best = new Map<string, Best>([[key(0, 0, 0, 0), { sum: 0, picks: [] }]]);
  list.forEach((ch, i) => {
    const next = new Map(best);
    for (const [k, b] of best) {
      const [n, f, m, c] = [...k].map(Number);
      if (n >= 5) continue;
      const nf = f + +ch.role.front;
      const nm = m + +ch.role.marksman;
      const nc = c + +ch.role.controller;
      if (nf > cap.f || nm > cap.m || nc > cap.c) continue;
      const nk = key(n + 1, nf, nm, nc);
      const sum = b.sum + ch.pick;
      // Ties keep the earlier (more picked) champions.
      if (!next.has(nk) || sum > next.get(nk)!.sum) next.set(nk, { sum, picks: [...b.picks, i] });
    }
    best = next;
  });
  const done = best.get(key(5, cap.f, cap.m, cap.c));
  return done ? done.picks.map((i) => list[i].alias) : [];
}

let pool: { alias: string; pick: number; role: Role }[] | null = null;
/** Every champion with a live pick rate and classes, most picked first. */
function shapePool() {
  if (pool) return pool;
  const tags = readRepoJson<Tags>("champions/tags.json")?.champions ?? {};
  const byId = new Map(Object.values(tags).map((c) => [c.id, c]));
  const ids = championIds as Record<string, number>;
  const seen = new Set<string>();
  pool = liveWithChange()
    .live.flatMap((r) => {
      const c = byId.get(ids[r.name]);
      if (!c || r.build || seen.has(r.name) || !(r.pick_rate > 0)) return [];
      seen.add(r.name);
      return [{ alias: r.name, pick: r.pick_rate, role: shapeRole(c) }];
    })
    .sort((a, b) => b.pick - a.pick || a.alias.localeCompare(b.alias));
  return pool;
}
