"use client";

import { useEffect, useState } from "react";
import { getParam, setParams } from "@/lib/url-state";
import { useT } from "./I18n";

// The Tier List's Champions tab: single champions, Duos (?cview=duos), Full teams (?cview=teams) or Anti-heal &
// anti-shield (?cview=team; it was Best pick until 2026-12-11, the link stays), so the three main tabs stay Champions,
// Augments and Items. The other views mount the first time they're opened. Old ?tab=duos links land here.
type View = "solo" | "duos" | "teams" | "team";

export default function ChampionsPanel({
  solo,
  duos,
  teams,
  team,
}: {
  solo: React.ReactNode;
  duos?: React.ReactNode;
  /** Projected best full teams (lib/teams.ts), ?cview=teams. */
  teams?: React.ReactNode;
  team?: React.ReactNode;
}) {
  const t = useT("tier-list");
  const [view, setView] = useState<View>("solo");
  const [opened, setOpened] = useState<Set<View>>(new Set());
  useEffect(() => {
    // Letter case is ignored, like ?tab= (#1247): a typed or shared ?cview=DUOS opened single champions (walkthrough 2026-12-18).
    const fromUrl = (): View => {
      const cview = getParam("cview")?.toLowerCase();
      return duos && cview === "duos" ? "duos" : teams && cview === "teams" ? "teams" : team && cview === "team" ? "team" : "solo";
    };
    if (duos && getParam("tab")?.toLowerCase() === "duos") {
      setParams({ tab: null, cview: "duos" });
      setView("duos");
    } else setView(fromUrl());
    // Switching to Augments or Items drops ?cview= (and Duos' ?dview=) from the address (SubTabs clears, Nico
    // 2026-12-23), so a link shared from there doesn't reopen a sub-view. Coming back, or Back and Forward, follow the
    // address; views it doesn't name are closed, so one opened again starts from the address too (Duos' list).
    const sync = () => {
      const v = fromUrl();
      setView(v);
      if (v === "solo") setOpened(new Set());
    };
    // deeparam-url: every address change made on the page (url-state.ts setParams), tab switches included.
    window.addEventListener("popstate", sync);
    window.addEventListener("deeparam-url", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("deeparam-url", sync);
    };
  }, [duos, teams, team]);
  useEffect(() => {
    if (view !== "solo")
      setOpened((o) => (o.has(view) ? o : new Set(o).add(view)));
  }, [view]);
  if (!duos && !teams && !team) return <>{solo}</>;
  const pick = (v: View) => {
    if (v === view) return;
    setView(v);
    // Search and sort belong to the view they were set on (team and opts: old Best pick links).
    setParams({
      cview: v === "solo" ? null : v,
      q: null,
      sort: null,
      team: null,
      opts: null,
    });
  };
  const views: [View, string, React.ReactNode][] = [
    ["solo", "Champions", solo],
    ...(duos
      ? [["duos", "Duos", duos] as [View, string, React.ReactNode]]
      : []),
    ...(teams
      ? [["teams", "Full teams", teams] as [View, string, React.ReactNode]]
      : []),
    ...(team
      ? [["team", "Anti-heal & anti-shield", team] as [View, string, React.ReactNode]]
      : []),
  ];
  return (
    <>
      <div className="seg champ-view" role="group" aria-label={t("Champions")}>
        {views.map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => pick(v)}
          >
            {t(label)}
          </button>
        ))}
      </div>
      {views.map(([v, , node]) =>
        v === "solo" ? (
          <div key={v} hidden={view !== v}>
            {node}
          </div>
        ) : (
          opened.has(v) && (
            <div key={v} hidden={view !== v}>
              {node}
            </div>
          )
        ),
      )}
    </>
  );
}
