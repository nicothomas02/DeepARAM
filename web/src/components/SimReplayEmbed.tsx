"use client";

import { useCallback, useEffect, useState } from "react";
import Embed from "@/components/Embed";
import Skeleton from "@/components/Skeleton";

// "?r=2": the owner's browser may still hold the old owner-only full.html, which was cached privately for a day.
const FULL = "/embed/simulator/full.html?r=2";
const LITE = "/embed/simulator/index.html?r=2";
// A new key: the old owner-only switch saved "2d" under "deeparam-sim-view", which must not carry over.
const LITE_KEY = "deeparam-sim-fewer-animations";

// The replay draws in 3D (champion models) by default, or in 2D with champion icons when the visitor picks
// "Performance mode". Both run the same fights, panel, sounds and controls; only the arena's drawing differs.
// The pick is remembered on this device. null until the saved pick is read: rendering the 3D page first and
// swapping made Performance mode visitors download three.js (and, on slow phones, the 4 MB map and first models)
// for a page they never see. The switch itself sits in the Fight tab's top bar (components/SimFight.tsx).
export function useSimLite(): [boolean | null, (next: boolean) => void] {
  const [lite, setLite] = useState<boolean | null>(null);
  useEffect(() => {
    let saved = false;
    try {
      saved = localStorage.getItem(LITE_KEY) === "1";
      localStorage.removeItem("deeparam-sim-view");
    } catch {
      // Storage blocked: 3D stays the default.
    }
    setLite(saved);
  }, []);
  const pick = useCallback((next: boolean) => {
    setLite(next);
    try {
      localStorage.setItem(LITE_KEY, next ? "1" : "0");
    } catch {
      // Storage blocked: the pick lasts until the page closes.
    }
  }, []);
  // The 3D replay suggests Performance mode itself when even its lightest graphics can't keep up on this
  // device, and its button asks this page to switch (replay.js suggestLite).
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin === location.origin && e.data && e.data.type === "deeparam-sim-lite") pick(true);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [pick]);
  return [lite, pick];
}

// The fight replay. team: the Fight tab's 2v2, 3v3 or 5v5 preset (2026-12-06): the same page in its true 5v5
// mode (?team=N), which replays the fight team.html (on the same page) sends it.
export default function SimReplayEmbed({ team, lite }: { team?: number; lite: boolean | null }) {
  const src = (lite ? LITE : FULL) + (team ? `&team=${team}` : "");
  const title = team ? "Mayhem teamfight replay" : "Mayhem fight replay";
  const minHeight = team ? 760 : 900;
  return lite === null ? (
    <div className="embed" data-loading="" style={{ minHeight }}>
      <Skeleton kind="chart" label={`Loading ${title}…`} />
    </div>
  ) : (
    <Embed key={src} src={src} title={title} minHeight={minHeight} />
  );
}
