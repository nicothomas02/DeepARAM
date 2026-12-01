import { T } from "@/components/I18n";
import FunStyleRow from "@/components/FunStyleRow";
import type { FunStyle } from "@/lib/fun-builds";

// Champion page: the champion's other playstyles (Nico 2026-11-30: "put more playstyles in champ pages even if they're
// significantly low play rate/win rate. For example, AP Yunara if one wished to optimize it"), each with its best
// simulated build, below the main builds and marked Projected (lib/fun-builds.ts).
const NS = "fun-builds";

export default function MorePlaystyles({ styles }: { styles: FunStyle[] }) {
  if (!styles.length) return null;
  return (
    <section className="cp-panel fb-panel" id="more-playstyles">
      <header>
        <h3>
          <T ns={NS}>More playstyles</T>
        </h3>
        <span className="cp-count">{styles.length}</span>
        <span className="cp-note">
          <span className="tag tag-mixed">
            <T ns={NS}>Projected</T>
          </span>
        </span>
      </header>
      <p className="fb-intro">
        <T ns={NS}>
          Each playstyle&apos;s best build in the Simulator, compared with the champion&apos;s usual playstyle. Both get their best items, augments and two stat anvils. Best matchups: the 5% of enemy teams that suit the build most.
        </T>
      </p>
      {styles.map((s) => (
        <FunStyleRow key={s.style} s={s} />
      ))}
    </section>
  );
}
