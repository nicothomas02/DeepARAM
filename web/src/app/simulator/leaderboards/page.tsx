import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Intro from "@/components/Intro";
import { T } from "@/components/I18n";
import { SimBoards, SimLeaderNotes } from "@/components/SimLeaderboards";
import { LEADER_STATS, simLeaderboards } from "@/lib/sim-leaderboards";
import { pageMeta } from "@/lib/meta";
import { patchName } from "@/lib/patch-name";

export const metadata: Metadata = pageMeta(
  "/simulator/leaderboards",
  "Simulator leaderboards",
  "Every ARAM Mayhem champion ranked by simulated damage, damage taken, mitigation, healing, shields and crowd control in teamfights, with its best build and its most common one.",
);

// The full leaderboards (Nico 2026-11-30): Home's "Most simulated damage" card links here. Peak (each champion's best
// Simulator build for the stat, Nico 2026-12-06) or Most common (its players' build), then one tab per stat, each
// ranking every champion by it; every table still sorts by any column, Peak's by the gap between the two.
export default function SimLeaderboardsPage() {
  const data = simLeaderboards();
  if (!data) notFound();
  return (
    <>
      <Intro
        eyebrow={
          <Link href="/simulator">
            <T>Simulator</T>
          </Link>
        }
        title={<T ns="tables">Simulator leaderboards</T>}
      />
      <SimLeaderNotes checks={data.checks} patch={data.patch && patchName(data.patch)} />
      <SimBoards rows={data.rows} stats={LEADER_STATS.map((s) => ({ ...s }))} />
    </>
  );
}
