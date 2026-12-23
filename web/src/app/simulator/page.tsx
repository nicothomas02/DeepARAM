import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import Intro from "@/components/Intro";
import { T } from "@/components/I18n";
import { text } from "@/lib/content";
import Pending from "@/components/Pending";
import SimBuildsTable, { type SimBuild } from "@/components/SimBuildsTable";
import SimFight from "@/components/SimFight";
import SimLeaderboardsLazy from "@/components/SimLeaderboardsLazy";
import SubTabs from "@/components/SubTabs";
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

const PRELOAD_BOARDS = `if(/[?&]tab=leaderboards(&|$)/i.test(location.search)){var l=document.createElement("link");l.rel="preload";l.as="fetch";l.crossOrigin="anonymous";l.href="/data/sim-leaderboards.json";document.head.appendChild(l)}`;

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
  // One Fight tab (2026-12-05): size presets 1v1, 2v2, 3v3 and 5v5 (components/SimFight.tsx). The old 2v2 and
  // Teamfight tabs' links open it at 2v2 and 5v5.
  if (hasReplays || repoHas(`${VIEWER}/team.html`)) {
    tabs.push({
      id: "replays",
      label: "Fight",
      aliases: ["2v2", "teamfight"],
      content: <SimFight />,
      // A link to another tab doesn't load the replay (about 10 MB of 3D models on a desktop) behind it.
      deferred: true,
    });
  }
  // The full leaderboards, a tab per stat (Nico 2026-12-11: in this tab again, not on a page of their own; the old
  // /simulator/leaderboards links redirect here, next.config.ts). Their data loads when the tab first opens.
  if (repoHas(`${VIEWER}/replay-data/leaderboards.json`)) {
    tabs.push({
      id: "leaderboards",
      label: "Leaderboards",
      content: <SimLeaderboardsLazy />,
      lazy: true,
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

  // Tuning and Accuracy are Methodology > Research studies now (Nico, 2026-12-07); next.config.ts redirects their old
  // ?tab= links there.

  return (
    <>
      <Intro eyebrow="Simulator" title={<T ns="sim-analysis">{text("page./simulator.title", "Teamfight damage, simulated.")}</T>}>
        <T ns="sim-analysis">
          {
            "An experiment: results can shift as the model changes. Monte Carlo teamfights against enemy teams weighted by Mayhem pick rates, with a build search for every champion. Use it to compare builds for one champion, not to rank champions."
          }
        </T>
      </Intro>
      {/* A link straight to Leaderboards starts fetching its data while the page's code is still loading. */}
      <script dangerouslySetInnerHTML={{ __html: PRELOAD_BOARDS }} />
      {tabs.length ? (
        <SubTabs tabs={tabs} ns="simulator" clears={["stat", "builds", "allies"]} />
      ) : (
        <Pending pr={4}>
          The simulator is in the repo, but its results haven&apos;t been generated for the site yet. See
        </Pending>
      )}
    </>
  );
}
