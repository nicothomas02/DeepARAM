import type { Metadata } from "next";
import ChampionRedirect from "@/components/ChampionRedirect";
import { T } from "@/components/I18n";
import Intro from "@/components/Intro";
import { Breadcrumbs } from "@/components/JsonLd";
import { championAliases, champList } from "@/lib/champions";
import { livePatch, liveTiers } from "@/lib/highlights";
import { pageMeta } from "@/lib/meta";
import "./champions.css";
import { patchName } from "@/lib/patch-name";
import { playstyleClusters } from "@/lib/analysis";
import Playstyles from "./Playstyles";
import ChampionIndex from "./ChampionIndex";
import { championTags, championTagData } from "@/lib/champion-tags";

export const metadata: Metadata = pageMeta(
  "/champions",
  "ARAM Mayhem Champions A to Z",
  "Every League of Legends champion in ARAM Mayhem, A to Z, with their tier on the current patch. Open one for its build, augments and teammates.",
);

// Every champion page, linked from one place, so each can be found from the footer and by search engines.
// Old /champions#Ahri links still forward to that champion's page.
export default function Page() {
  const tiers = new Map(liveTiers().map((c) => [c.id, c.tier]));
  const { info } = championTagData();
  return (
    <>
      <Breadcrumbs trail={[["Champions", "/champions"]]} />
      <ChampionRedirect aliases={championAliases()} />
      <Intro eyebrow={<T>Champions</T>} title={<T ns="champions">Every Mayhem champion, A to Z.</T>}>
        <T ns="champions" v={{ patch: patchName(livePatch()) }}>
          {"Tiers are for patch {patch}. Open a champion for their build, augments and best teammates."}
        </T>
      </Intro>
      <ChampionIndex
        champs={champList().map((c) => ({ id: c.id, name: c.name, tier: tiers.get(c.id), classes: championTags(c.id).filter((x) => info[x]?.kind === "class") }))}
        classes={Object.entries(info)
          .filter(([, x]) => x.kind === "class")
          .map(([name, x]) => [name, x.color] as [string, string])}
      />
      <Playstyles data={playstyleClusters()} />
    </>
  );
}
