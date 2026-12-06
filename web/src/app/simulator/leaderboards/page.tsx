import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Intro from "@/components/Intro";
import { T } from "@/components/I18n";
import SubTabs from "@/components/SubTabs";
import { SimLeaderNotes, SimLeaderTable } from "@/components/SimLeaderboards";
import { LEADER_STATS, simLeaderboards } from "@/lib/sim-leaderboards";
import { pageMeta } from "@/lib/meta";
import { patchName } from "@/lib/patch-name";

export const metadata: Metadata = pageMeta(
  "/simulator/leaderboards",
  "Simulator leaderboards",
  "Every ARAM Mayhem champion ranked by simulated damage, damage taken, mitigation, healing, shields and crowd control in teamfights.",
);

// The full leaderboards (Nico 2026-11-30): Home's "Most simulated damage" card links here. One tab per stat, each
// ranking every champion by it; every table still sorts by any column.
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
      <SubTabs
        ns="tables"
        tabs={LEADER_STATS.map((s) => ({
          id: s.tab,
          label: s.label,
          content: <SimLeaderTable rows={data.rows} sort={s.key} urlTab={s.tab} />,
        }))}
      />
    </>
  );
}
