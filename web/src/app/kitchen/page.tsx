import type { Metadata } from "next";
import BuildChecks from "@/components/BuildChecks";
import MythChecks from "@/components/MythChecks";
import { SHOW_AUGMENT_WIN_RATES } from "@/lib/augment-policy";
import Embed from "@/components/Embed";
import Intro from "@/components/Intro";
import NeedsScript from "@/components/NeedsScript";
import SubTabs from "@/components/SubTabs";
import { T } from "@/components/I18n";
import ToolPage, { toolMetadata } from "@/components/ToolPage";
import { checks, myths } from "@/lib/checks";
import { repoHas } from "@/lib/repo-data";
import { discoverToolTabs } from "@/lib/tabs";

// The Kitchen: the weekly Chef Special and its archive (/kitchen#chefs-special-YYYY-MM-DD), Traps (?tab=traps: builds that work on paper but not in real games) and the Bug
// finder (?tab=bug-finder: interactions that might be broken, to test in game). Formerly The Lab.
// Chef Specials are for fun (Nico, 2026-11-12): they may lean on augments players rarely or never get on that champion.
const FOR_FUN = "Chef Specials are just for fun. Some use augments that rarely or never show up on that champion, so don't count on getting them.";

export const metadata: Metadata = toolMetadata("/kitchen");

export default function KitchenPage() {
  const tab = discoverToolTabs().find((t) => t.href === "/kitchen");
  if (!tab || !repoHas("tools/fun/index.html")) return <ToolPage href="/kitchen" />;
  const found = checks();
  return (
    <>
      <Intro title={<T ns="tool-pages">{tab.label}</T>}>{tab.body && <T ns="tool-pages">{tab.body}</T>}</Intro>
      <NeedsScript />
      <SubTabs
        ns="tool-pages"
        tabs={[
          {
            id: "chef-specials",
            label: "Chef Specials",
            content: (
              <>
                <p className="subtab-note">
                  <T ns="tool-pages">{FOR_FUN}</T>
                </p>
                <Embed src={`/embed/${tab.slug}/${tab.entry}`} title={tab.label} ownTitle />
              </>
            ),
          },
          { id: "traps", label: "Traps", content: <BuildChecks mode="traps" findings={found.traps} /> },
          { id: "myths", label: "Myth or Real?", content: <MythChecks myths={myths(SHOW_AUGMENT_WIN_RATES)} /> },
          { id: "bug-finder", label: "Bug finder", content: <BuildChecks mode="bugs" findings={found.bugs} /> },
        ]}
      />
    </>
  );
}
