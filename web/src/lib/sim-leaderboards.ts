import "server-only";
import type { LeaderChecks, LeaderRow } from "@/components/SimLeaderboards";
import { simPieces } from "./highlights";
import { readRepoJson } from "./repo-data";

// The Simulator's leaderboards (simulator/tools/build_sim_leaderboards.py): every champion with its players'
// most-played build in Mayhem teamfights, one number per stat. Shown on /simulator/leaderboards; Home's
// "Most simulated damage" card is its top five by damage.

/** Each stat, in tab order: its key in leaderboards.json and the tab's label. */
export const LEADER_STATS = [
  { key: "dps", tab: "damage", label: "Damage" },
  { key: "damage_taken", tab: "taken", label: "Damage taken" },
  { key: "damage_mitigated", tab: "mitigated", label: "Damage mitigated" },
  { key: "healing", tab: "healing", label: "Healing" },
  { key: "shielding", tab: "shields", label: "Shields" },
  { key: "ally_heal_shield", tab: "allies", label: "Heals and shields for allies" },
  { key: "cc_seconds", tab: "cc", label: "Crowd control" },
] as const;

type Board = {
  patch: string | null;
  checks: LeaderChecks;
  champions: (Record<string, number> & { champion: string; role: string; items: string[]; augments: string[] })[];
};

export function simLeaderboards(): { rows: LeaderRow[]; checks: LeaderChecks; patch: string | null } | null {
  const boards = readRepoJson<Board>("simulator/viewer/replay-data/leaderboards.json");
  if (!boards) return null;
  const { item, augment } = simPieces();
  const rows: LeaderRow[] = boards.champions.map((c) => ({
    champion: c.champion,
    role: c.role,
    stats: Object.fromEntries(LEADER_STATS.map(({ key }) => [key, Number(c[key] ?? 0)])),
    items: c.items.map(item),
    augments: c.augments.map(augment),
  }));
  return { rows, checks: boards.checks, patch: boards.patch };
}
