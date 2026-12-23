"use client";

import { useEffect, useRef, useState } from "react";
import Embed from "@/components/Embed";
import SimReplayEmbed, { useSimLite } from "@/components/SimReplayEmbed";
import { useT } from "@/components/I18n";
import { getParam, setParams } from "@/lib/url-state";

// The Simulator's one Fight tab (2026-12-05: the 2v2 and Teamfight tabs folded in). A size preset picks the fight:
// 1v1 is the replay (your champion against random or chosen enemies, animated); 2v2, 3v3 and 5v5 are the team page
// (Your team and Enemy team pickers, Random fills both lineups, "Simulate the fight" runs the engine's team mode).
// Old links keep working: ?tab=2v2 opens 2v2 and ?tab=teamfight opens 5v5 (SubTabs aliases them to this tab).
// 2026-12-06: the team presets run the engine's true 5v5 (every champion's kit acting in one fight), and the replay
// above the team page draws that fight in 3D or Performance mode (team.html posts it to the replay frame).
// 2026-12-07 (Nico: "less buttons ... instant random button toward top"): one top bar holds the sizes, Random (a
// random champion's replay in 1v1, random teams fought at once in 2v2 to 5v5) and the Performance mode switch.
const SIZES = [1, 2, 3, 5] as const;
type Size = (typeof SIZES)[number];
const OLD_TABS: Record<string, Size> = { "2v2": 2, teamfight: 5 };

export default function SimFight() {
  const t = useT("simulator");
  const [size, setSize] = useState<Size>(1);
  // ?allies=Jinx,Lux,... (the Tier List's Full teams, "Simulate this team"): the team page starts with that team.
  const [allies, setAllies] = useState("");
  const [lite, setLite] = useSimLite();
  const box = useRef<HTMLDivElement>(null);
  // The frames on this tab do the work: the replay picks a random champion (1v1), team.html fills both teams and
  // fights (2v2 to 5v5). A frame that isn't ready yet ignores it.
  const random = () => {
    for (const f of box.current?.querySelectorAll("iframe") ?? []) f.contentWindow?.postMessage({ type: "deeparam-sim-random" }, location.origin);
  };
  useEffect(() => {
    const old = OLD_TABS[getParam("tab") ?? ""];
    const asked = Number(getParam("size")) as Size;
    const want = old ?? (SIZES.includes(asked) ? asked : 1);
    setSize(want);
    setAllies(getParam("allies") ?? "");
    // An old 2v2 or Teamfight link becomes the Fight tab's own address.
    if (old) setParams({ tab: null, size: String(old) });
  }, []);
  const pick = (n: Size) => {
    setSize(n);
    setParams({ size: n === 1 ? null : String(n) });
  };
  // A fight the visitor started (Simulate, Random, Most popular teams) brings the replay into view when it's off screen.
  const replay = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || !e.data || e.data.type !== "deeparam-team-shown" || !e.data.user) return;
      const box = replay.current;
      if (!box) return;
      const r = box.getBoundingClientRect();
      if (r.top < 0 || r.top > innerHeight * 0.5) box.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return (
    <div className="sim-fight" ref={box}>
      <div className="sim-bar">
        <div className="seg sim-sizes" role="radiogroup" aria-label={t("Team size")}>
          {SIZES.map((n) => (
            <button key={n} type="button" role="radio" aria-checked={size === n} onClick={() => pick(n)}>
              {n}v{n}
            </button>
          ))}
        </div>
        <button type="button" className="sim-random" onClick={random} title={t(size === 1 ? "Pick a random champion" : "Fill both teams with random champions")}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="4" />
            <circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" stroke="none" />
            <circle cx="15.5" cy="15.5" r="1.3" fill="currentColor" stroke="none" />
            <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
          </svg>
          {t("Random")}
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={lite === true}
          aria-label={t("Performance mode")}
          title={t("Performance mode")}
          className="sim-lite"
          onClick={() => setLite(!lite)}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M13 2 4 14h7l-1 8 9-12h-7z" />
          </svg>
          <span className="sim-lite-text">{t("Performance mode")}</span>
        </button>
      </div>
      {size === 1 ? (
        <SimReplayEmbed lite={lite} />
      ) : (
        <>
          <div ref={replay} className="sim-team-replay">
            <SimReplayEmbed key={size} team={size} lite={lite} />
          </div>
          <Embed key={size} src={`/embed/simulator/team.html?size=${size}${allies ? `&allies=${encodeURIComponent(allies)}` : ""}`} title={`Mayhem ${size}v${size}`} minHeight={size === 5 ? 1100 : 900} />
        </>
      )}
    </div>
  );
}
