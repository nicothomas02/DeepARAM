import "server-only";
import type { LeaderChecks, LeaderRow, PeakFrom } from "@/components/SimLeaderboards";
import { simPieces } from "./highlights";
import { readRepoJson } from "./repo-data";

// The Simulator's leaderboards (simulator/tools/build_sim_leaderboards.py): every champion with two builds in Mayhem
// teamfights, one number per stat for each: its peak (the Simulator's best build for that stat, searched within its
// live Mayhem augments), its best case (the same over those builds' items and augments mixed, and best-in-slot builds
// from the augment research) and its most common (its players' most-played build). Shown on /simulator/leaderboards;
// Home's "Most simulated damage" card is its top five by peak damage.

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

type Build = { items: string[]; augments: string[] };
type Board = {
  patch: string | null;
  checks: LeaderChecks;
  champions: (Record<string, number> & {
    champion: string;
    role: string;
    items: string[];
    augments: string[];
    builds?: Build[];
    peak?: Record<string, { v: number; b: number; from: string }>;
    best?: Record<string, { v: number; b: number; from: string }>;
  })[];
};

const board = () => readRepoJson<Board>("simulator/viewer/replay-data/leaderboards.json");

export function simLeaderboards(): { rows: LeaderRow[]; checks: LeaderChecks; patch: string | null } | null {
  const boards = board();
  if (!boards) return null;
  const { item, augment } = simPieces();
  const rows: LeaderRow[] = boards.champions.map((c) => {
    // A stat's peak or best case: its number and the build (an index into builds) that reached it.
    const picks = (m?: Record<string, { v: number; b: number; from: string }>) =>
      Object.fromEntries(
        Object.entries(m ?? {}).map(([k, p]) => {
          const b = c.builds?.[p.b] ?? { items: c.items, augments: c.augments };
          const from: PeakFrom = p.from === "popular" || p.from === "search" || p.from === "mix" || p.from === "bis" ? p.from : "other";
          return [k, { v: p.v, from, items: b.items.map(item), augments: b.augments.map(augment) }];
        }),
      );
    return {
      champion: c.champion,
      role: c.role,
      stats: Object.fromEntries(LEADER_STATS.map(({ key }) => [key, Number(c[key] ?? 0)])),
      items: c.items.map(item),
      augments: c.augments.map(augment),
      peak: picks(c.peak),
      best: picks(c.best),
    };
  });
  return { rows, checks: boards.checks, patch: boards.patch };
}
