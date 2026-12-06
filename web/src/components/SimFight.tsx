"use client";

import { useEffect, useRef, useState } from "react";
import Embed from "@/components/Embed";
import SimReplayEmbed from "@/components/SimReplayEmbed";
import { useT } from "@/components/I18n";
import { getParam, setParams } from "@/lib/url-state";

// The Simulator's one Fight tab (2026-12-05: the 2v2 and Teamfight tabs folded in). A size preset picks the fight:
// 1v1 is the replay (your champion against random or chosen enemies, animated); 2v2, 3v3 and 5v5 are the team page
// (Your team and Enemy team pickers, Random fills both lineups, "Simulate the fight" runs the engine's team mode).
// Old links keep working: ?tab=2v2 opens 2v2 and ?tab=teamfight opens 5v5 (SubTabs aliases them to this tab).
// 2026-12-06: the team presets run the engine's true 5v5 (every champion's kit acting in one fight), and the replay
// above the team page draws that fight in 3D or Performance mode (team.html posts it to the replay frame).
const SIZES = [1, 2, 3, 5] as const;
type Size = (typeof SIZES)[number];
const OLD_TABS: Record<string, Size> = { "2v2": 2, teamfight: 5 };

export default function SimFight() {
  const t = useT("simulator");
  const [size, setSize] = useState<Size>(1);
  useEffect(() => {
    const old = OLD_TABS[getParam("tab") ?? ""];
    const asked = Number(getParam("size")) as Size;
    const want = old ?? (SIZES.includes(asked) ? asked : 1);
    setSize(want);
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
    <div className="sim-fight">
      <div className="seg sim-sizes" role="radiogroup" aria-label={t("Team size")}>
        {SIZES.map((n) => (
          <button key={n} type="button" role="radio" aria-checked={size === n} onClick={() => pick(n)}>
            {n}v{n}
          </button>
        ))}
      </div>
      {size === 1 ? (
        <SimReplayEmbed />
      ) : (
        <>
          <div ref={replay} className="sim-team-replay">
            <SimReplayEmbed key={size} team={size} />
          </div>
          <Embed key={size} src={`/embed/simulator/team.html?size=${size}`} title={`Mayhem ${size}v${size}`} minHeight={size === 5 ? 1100 : 900} />
        </>
      )}
    </div>
  );
}
