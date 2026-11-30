import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import Embed from "@/components/Embed";
import Intro from "@/components/Intro";
import { T } from "@/components/I18n";
import { text } from "@/lib/content";
import Pending from "@/components/Pending";
import SimBuildsTable, { type SimBuild } from "@/components/SimBuildsTable";
import SimLeaderboards, { type LeaderChecks, type LeaderRow } from "@/components/SimLeaderboards";
import { simPieces } from "@/lib/highlights";
import SimReplayEmbed from "@/components/SimReplayEmbed";
import SubTabs from "@/components/SubTabs";
import { AccuracyTab, TuningTab } from "@/components/SimAnalysisTabs";
import { itemPages } from "@/lib/item-pages";
import type { Tuning, Validation } from "@/lib/sim-analysis";
import { readRepoJson, repoHas } from "@/lib/repo-data";

export const metadata: Metadata = pageMeta("/simulator", "ARAM Mayhem Teamfight Simulator", "Simulated ARAM Mayhem teamfights, simulated builds and fight replays for every champion.");

type Named = Record<string, { name: string; id: number }>;
type BestBuilds = {
  champions: {
    champion: string;
    name: string;
    role: string;
    parse_quality: string;
    build: { items: string[]; augments: string[] };
    summary: { mean_dps: number; median: number; survival_rate: number; time_alive: number };
  }[];
};

const VIEWER = "simulator/viewer";
const STATS = ["dps", "damage_taken", "damage_mitigated", "healing", "shielding", "ally_heal_shield", "cc_seconds"];

export default function SimulatorPage() {
  if (!repoHas(`${VIEWER}/index.html`) && !repoHas("simulator/README.md")) {
    return (
      <>
        <Intro eyebrow="Simulator" title={<T ns="sim-analysis">{text("page./simulator.title", "Teamfight damage, simulated.")}</T>} />
        <Pending pr={4}>The simulator appears here once it is merged:</Pending>
      </>
    );
  }

  const best = readRepoJson<BestBuilds>(`${VIEWER}/replay-data/best-builds.json`);
  const items = readRepoJson<{ items: Named }>("simulator/data/items.json")?.items ?? {};
  const augments = readRepoJson<{ augments: Named }>("simulator/data/augments.json")?.augments ?? {};
  const hasReplays = repoHas(`${VIEWER}/replay-data/index.json`);

  const tabs = [];
  if (hasReplays) {
    tabs.push({
      id: "replays",
      label: "1v1",
      content: <SimReplayEmbed />,
    });
  }
  if (repoHas(`${VIEWER}/team.html`)) {
    // The same teamfight page with both teams fixed at two.
    tabs.push({
      id: "2v2",
      label: "2v2",
      lazy: true,
      content: <Embed src="/embed/simulator/team.html?size=2" title="Mayhem 2v2" minHeight={900} />,
    });
    tabs.push({
      id: "teamfight",
      label: "Teamfight",
      lazy: true,
      content: <Embed src="/embed/simulator/team.html" title="Mayhem teamfight" minHeight={1100} />,
    });
  }
  // Leaderboards: every champion with its players' most-played build (simulator/tools/build_sim_leaderboards.py).
  const boards = readRepoJson<{ patch: string | null; checks: LeaderChecks; champions: (Record<string, number> & { champion: string; role: string; items: string[]; augments: string[] })[] }>(
    `${VIEWER}/replay-data/leaderboards.json`,
  );
  if (boards) {
    const { item, augment } = simPieces();
    const rows: LeaderRow[] = boards.champions.map((c) => ({
      champion: c.champion,
      role: c.role,
      stats: Object.fromEntries(STATS.map((k) => [k, Number(c[k] ?? 0)])),
      items: c.items.map(item),
      augments: c.augments.map(augment),
    }));
    tabs.push({
      id: "leaderboards",
      label: "Leaderboards",
      content: <SimLeaderboards rows={rows} checks={boards.checks} patch={boards.patch} />,
    });
  }
  if (best) {
    const builds: SimBuild[] = best.champions.map((c) => ({
      row: { name: c.champion, role: c.role, dps: c.summary.mean_dps, survival: c.summary.survival_rate, alive: c.summary.time_alive },
      items: c.build.items.map((i) => [items[i]?.id ?? 0, items[i]?.name ?? i]),
      augments: c.build.augments.map((a) => [augments[a]?.id ?? 0, augments[a]?.name ?? a]),
    }));
    tabs.push({
      id: "builds",
      label: "Simulated builds",
      content: <SimBuildsTable builds={builds} />,
    });
  }


  // Tuning-sensitivity curves and the accuracy report (simulator/tools/sensitivity.py and validation.py).
  const tuning = readRepoJson<Tuning>("simulator/analysis/tuning-sensitivity.json");
  if (tuning) {
    const champions = tuning.champions.map((c) => ({ id: c.champion, name: c.name })).sort((a, b) => a.name.localeCompare(b.name));
    const itemInfo = Object.fromEntries(itemPages().map((i) => [i.id, { icon: i.icon ?? "", slug: i.slug }]));
    tabs.push({ id: "tuning", label: "Tuning", lazy: true, content: <TuningTab tuning={tuning} champions={champions} itemInfo={itemInfo} /> });
  }
  const validation = readRepoJson<Validation>("simulator/analysis/validation.json");
  if (validation) tabs.push({ id: "accuracy", label: "Accuracy", content: <AccuracyTab v={validation} /> });

  return (
    <>
      <Intro eyebrow="Simulator" title={<T ns="sim-analysis">{text("page./simulator.title", "Teamfight damage, simulated.")}</T>}>
        <T ns="sim-analysis">
          {
            "An experiment: results can shift as the model changes. Monte Carlo teamfights against enemy teams weighted by Mayhem pick rates, with a build search for every champion. Use it to compare builds for one champion, not to rank champions."
          }
        </T>
      </Intro>
      {tabs.length ? (
        <SubTabs tabs={tabs} />
      ) : (
        <Pending pr={4}>
          The simulator is in the repo, but its results haven&apos;t been generated for the site yet. See
        </Pending>
      )}
    </>
  );
}
