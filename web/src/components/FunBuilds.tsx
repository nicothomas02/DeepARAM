/* eslint-disable @next/next/no-img-element -- small local icons */
import Link from "next/link";
import { Name, T } from "@/components/I18n";
import FunStyleRow from "@/components/FunStyleRow";
import type { FunStyle } from "@/lib/fun-builds";

// Tier List: Fun builds (Nico 2026-11-30: "compare to top 5% for fun builds (maybe make different section)"). Off-meta
// playstyles that lose on average but whose best 5% of matchups reach or beat the usual build at its best, highest
// ceiling first. Projected: simulator only (lib/fun-builds.ts).
const NS = "fun-builds";

export default function FunBuilds({ rows }: { rows: (FunStyle & { alias: string; name: string })[] }) {
  return (
    <div className="fb-list">
      <p className="patch-note subtab-note">
        <T ns={NS}>
          Off-meta builds that lose on average but, with the right augments, anvils and enemy team, match or beat the usual build at its best. Best matchups: the 5% of enemy teams that suit the build most.
        </T>{" "}
        <span className="tag tag-mixed">
          <T ns={NS}>Projected</T>
        </span>
      </p>
      {rows.map((r) => (
        <div className="fb-champ" key={`${r.alias}-${r.style}`}>
          <Link href={`/champions/${r.alias}#more-playstyles`} className="fb-who">
            <img src={`/icons/champions/${r.alias}.webp`} alt="" width={36} height={36} loading="lazy" />
            <Name kind="champions" id={r.alias}>
              {r.name}
            </Name>
          </Link>
          <FunStyleRow s={r} />
        </div>
      ))}
    </div>
  );
}
