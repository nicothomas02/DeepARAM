/* eslint-disable @next/next/no-img-element -- small local icons */
import { Name, T } from "@/components/I18n";
import { CUE_LABEL, signedPct, type FunStyle, type Icon } from "@/lib/fun-builds";
import "./fun-builds.css";

// One simulated playstyle build: items, augments, anvils, its average and its best matchups against the champion's usual
// build at its best. Shared by the champion page's More playstyles card and the Tier List's Fun builds tab.
const NS = "fun-builds";

const VERDICT: Record<string, string> = {
  "high-ceiling": "High ceiling",
  close: "Close at its best",
  behind: "Behind even at its best",
  tech: "Simulator rates it higher",
  unrated: "Not compared",
};

function Icons({ list, kind }: { list: Icon[]; kind: "items" | "augments" }) {
  return (
    <span className={`fb-icons fb-${kind}`}>
      {list.map((x, i) =>
        x.icon ? <img key={`${x.id}-${i}`} src={x.icon} alt={x.name} title={x.name} width={30} height={30} loading="lazy" /> : null,
      )}
    </span>
  );
}

export default function FunStyleRow({ s }: { s: FunStyle }) {
  const tech = s.verdict === "tech";
  const unrated = s.verdict === "unrated";
  return (
    <div className="fb-row" data-verdict={s.verdict}>
      <div className="fb-name">
        <b>
          <T ns={NS}>{s.label}</T>
          {s.combo && (
            <>
              {": "}
              {s.combo.map((a, i) => (
                <span key={a.id}>
                  {i > 0 && " + "}
                  <Name kind="augments" id={String(a.id)}>
                    {a.name}
                  </Name>
                </span>
              ))}
            </>
          )}
        </b>
        <span className={`fb-verdict fb-v-${s.verdict}`}>
          <T ns={NS}>{VERDICT[s.verdict] ?? s.verdict}</T>
        </span>
      </div>
      <div className="fb-build">
        <Icons list={s.items} kind="items" />
        <Icons list={s.augments} kind="augments" />
        {s.anvils.length > 0 && (
          <small className="fb-anvils">
            <T ns={NS}>Anvils</T>:{" "}
            {s.anvils.map((a, i) => (
              <span key={i}>
                {i > 0 && ", "}
                <T ns={NS}>{a}</T>
              </span>
            ))}
          </small>
        )}
      </div>
      <div className="fb-nums">
        {unrated ? (
          <small>
            <T ns={NS}>The Simulator can&apos;t tune the usual build the same way, so there is nothing like for like to compare with</T>
          </small>
        ) : tech ? (
          <small>
            <T ns={NS}>Above the usual build in the simulator, not yet in real games</T>
          </small>
        ) : (
          <>
            <span>
              <b className={s.best > 0 ? "up" : undefined}>{signedPct(s.best)}</b>{" "}
              <small>
                <T ns={NS}>best matchups</T>
              </small>
            </span>
            <span>
              <b className={s.mean < 0 ? "down" : "up"}>{signedPct(s.mean)}</b>{" "}
              <small>
                <T ns={NS}>average</T>
              </small>
            </span>
          </>
        )}
        {s.combo && s.synergy != null && (
          <small className="fb-combo">
            <span>
              <T ns={NS}>Synergy</T> <b className="up">+{s.synergyLow ?? s.synergy}%</b>
            </span>
            {s.bothOffered != null && (
              <span>
                <T ns={NS}>Both offered</T> {Math.max(1, Math.round(100 * s.bothOffered))}%
              </span>
            )}
            {s.ifOnly &&
              !tech &&
              !unrated &&
              s.combo.map((a) =>
                s.ifOnly![String(a.id)] != null ? (
                  <span key={a.id}>
                    <T ns={NS}>Only</T>{" "}
                    <Name kind="augments" id={String(a.id)}>
                      {a.name}
                    </Name>
                    : {signedPct(s.ifOnly![String(a.id)])}
                  </span>
                ) : null,
              )}
          </small>
        )}
        {!unrated && s.cues.length > 0 && (
          <small className="fb-cue">
            <T ns={NS}>Best against</T>{" "}
            {s.cues.map((c, i) => (
              <span key={c}>
                {i > 0 && ", "}
                <T ns={NS}>{CUE_LABEL[c] ?? c}</T>
              </span>
            ))}
          </small>
        )}
      </div>
    </div>
  );
}
