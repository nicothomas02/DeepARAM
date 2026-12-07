import "server-only";
import championNames from "@/data/champion-names.json";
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
type TeamsFile = { teams: Team[]; frontline_teams?: Team[] };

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

/** The two lists (Nico chose "Show both lists", 2026-11-24): strongest by data alone, and the best teams that hold a
 *  frontline (a Warden, Vanguard or Juggernaut; a design rule, not measured). No champion is in more than 3 teams of a
 *  list (teams.py MAX_PER_CHAMPION), so the list isn't one champion plus four others. */
export function fullTeams(): { data: TeamRow[]; frontline: TeamRow[] } {
  const file = readRepoJson<TeamsFile>("data/estimates/teams.json");
  return { data: toRows(file?.teams), frontline: toRows(file?.frontline_teams) };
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
    }))
    .sort((a, b) => b.score - a.score)
    .map(({ score, ...s }) => (void score, s));
  return { shapes, teams: file?.teams ?? 0, minGames: file?.min_games ?? 0 };
}
