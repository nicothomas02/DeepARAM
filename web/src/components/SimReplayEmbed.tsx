"use client";

import { useEffect, useState } from "react";
import Embed from "@/components/Embed";
import Skeleton from "@/components/Skeleton";
import { useT } from "@/components/I18n";

// "?r=2": the owner's browser may still hold the old owner-only full.html, which was cached privately for a day.
const FULL = "/embed/simulator/full.html?r=2";
const LITE = "/embed/simulator/index.html?r=2";
// A new key: the old owner-only switch saved "2d" under "deeparam-sim-view", which must not carry over.
const LITE_KEY = "deeparam-sim-fewer-animations";

// The 1v1 tab: the 3D replay (champion models) by default, or the 2D one with champion icons when the
// visitor picks "Performance mode". Both run the same fights, panel, sounds and controls; only
// the arena's drawing differs. The pick is remembered on this device.
// team: the Fight tab's 2v2, 3v3 or 5v5 preset (2026-12-06): the same page in its true 5v5 mode (?team=N), which
// replays the fight team.html (on the same page) sends it, with the same Performance mode pick.
// The frame waits until the saved pick is read: rendering the 3D page first and swapping made Performance mode
// visitors download three.js (and, on slow phones, the 4 MB map and first models) for a page they never see.
export default function SimReplayEmbed({ team }: { team?: number } = {}) {
  const t = useT("simulator");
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
  const pick = (next: boolean) => {
    setLite(next);
    try {
      localStorage.setItem(LITE_KEY, next ? "1" : "0");
    } catch {
      // Storage blocked: the pick lasts until the page closes.
    }
  };
  const toggle = () => pick(!lite);
  // The 3D replay suggests Performance mode itself when even its lightest graphics can't keep up on this
  // device, and its button asks this page to switch (replay.js suggestLite).
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin === location.origin && e.data && e.data.type === "deeparam-sim-lite") pick(true);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const src = (lite ? LITE : FULL) + (team ? `&team=${team}` : "");
  const title = team ? "Mayhem teamfight replay" : "Mayhem fight replay";
  const minHeight = team ? 760 : 900;
  return (
    <>
      <div className="sim-view-switch">
        <button type="button" role="switch" aria-checked={lite === true} className="chip-toggle" onClick={toggle}>
          {t("Performance mode")}
        </button>
      </div>
      {lite === null ? (
        <div className="embed" data-loading="" style={{ minHeight }}>
          <Skeleton kind="chart" label={`Loading ${title}…`} />
        </div>
      ) : (
        <Embed key={src} src={src} title={title} minHeight={minHeight} />
      )}
    </>
  );
}
