import "server-only";
import type { LeaderChecks, PeakFrom } from "@/components/SimLeaderboards";
import { LEADER_STATS, type PackedBoards, type PackedBuild, type PackedPeak, type PackedPiece } from "./sim-leaderboards-pack";
import { simPieces } from "./highlights";
import { readRepoJson } from "./repo-data";

// The Simulator's leaderboards (simulator/tools/build_sim_leaderboards.py): every champion with two builds in Mayhem
// teamfights, one number per stat for each: its peak (the Simulator's best build for that stat, searched within its
// live Mayhem augments), its best case (the same over those builds' items and augments mixed, and best-in-slot builds
// from the augment research) and its most common (its players' most-played build). Shown in the Simulator's Leaderboards tab
// (/data/sim-leaderboards.json, packed by lib/sim-leaderboards-pack.ts);
// Home's "Most simulated damage" card is its top five by peak damage.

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

/** The boards packed for the browser: each item, augment and build listed once (lib/sim-leaderboards-pack.ts). */
export function simLeaderboardsPacked(): PackedBoards | null {
  const boards = board();
  if (!boards) return null;
  const { item, augment } = simPieces();
  const lists = { items: [] as PackedPiece[], augments: [] as PackedPiece[] };
  const seen = { items: new Map<string, number>(), augments: new Map<string, number>() };
  const place = (kind: "items" | "augments", key: string) => {
    let i = seen[kind].get(key);
    if (i === undefined) {
      const p = (kind === "items" ? item : augment)(key);
      i = lists[kind].push([p.id, p.name, p.icon, p.href ?? 0]) - 1;
      seen[kind].set(key, i);
    }
    return i;
  };
  const rows = boards.champions.map((c) => {
    // The first build is its players' most common; the rest are the builds a peak or best case reached.
    const builds: PackedBuild[] = [];
    const where = new Map<string, number>();
    const add = (b: Build) => {
      const key = JSON.stringify(b);
      let i = where.get(key);
      if (i === undefined) {
        i = builds.push([b.items.map((k) => place("items", k)), b.augments.map((k) => place("augments", k))]) - 1;
        where.set(key, i);
      }
      return i;
    };
    add({ items: c.items, augments: c.augments });
    // A stat's peak or best case: its number and the build (an index into builds) that reached it.
    const picks = (m?: Record<string, { v: number; b: number; from: string }>) =>
      Object.fromEntries(
        Object.entries(m ?? {}).map(([k, p]): [string, PackedPeak] => {
          const from: PeakFrom = p.from === "popular" || p.from === "search" || p.from === "mix" || p.from === "bis" ? p.from : "other";
          return [k, [p.v, add(c.builds?.[p.b] ?? { items: c.items, augments: c.augments }), from]];
        }),
      );
    const p = picks(c.peak);
    const x = picks(c.best);
    return { c: c.champion, r: c.role, s: LEADER_STATS.map(({ key }) => Number(c[key] ?? 0)), b: builds, p, x };
  });
  return { patch: boards.patch, checks: boards.checks, items: lists.items, augments: lists.augments, rows };
}
