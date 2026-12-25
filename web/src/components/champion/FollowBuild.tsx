"use client";

import { useEffect, useState, type ReactNode } from "react";
import { T } from "@/components/I18n";
import { BUILD_TAB_EVENT } from "@/components/champion/StyleTabs";

// Sections further down a champion page follow the build tab open on the card (Nico 2026-12-24: "changing champ build on
// page should change rest of page ... AP Zeri still shows regular items when scrolling down"). StyleTabs announces the
// open tab (BUILD_TAB_EVENT, and data-on on its root); each section renders a view per tab on the server and this only
// shows the one that matches. Before the page runs (and for a tab with no view of its own) `fallback` shows: the page's
// default lists, which belong to the card's default tab.

/** The build tab open on the card, or null before StyleTabs has one. */
export function useBuildTab(): string | null {
  const [tab, setTab] = useState<string | null>(null);
  useEffect(() => {
    // StyleTabs, a sibling earlier on the page, may have announced its tab before this listened.
    setTab(document.querySelector(".cp-style-tabs")?.getAttribute("data-on") ?? null);
    const on = (e: Event) => setTab((e as CustomEvent<string>).detail ?? null);
    window.addEventListener(BUILD_TAB_EVENT, on);
    return () => window.removeEventListener(BUILD_TAB_EVENT, on);
  }, []);
  return tab;
}

/** One view per build tab (keys as StyleTabs'), `fallback` for the default tab and any tab not listed. `inline`: in a
 *  line of text (a panel's count). */
export default function FollowBuild({ views, fallback, inline = false }: { views: Record<string, ReactNode>; fallback: ReactNode; inline?: boolean }) {
  const tab = useBuildTab();
  const on = tab !== null && tab in views ? tab : null;
  const Box = inline ? "span" : "div";
  return (
    <>
      <Box className="cp-follow" data-follow="default" hidden={on !== null}>
        {fallback}
      </Box>
      {Object.entries(views).map(([key, view]) => (
        <Box key={key} className="cp-follow" data-follow={key} hidden={on !== key}>
          {view}
        </Box>
      ))}
    </>
  );
}

/** A list with nothing for the open build: said plainly, in place of the default build's rows. */
export function NoBuildData() {
  return (
    <p className="cp-empty-line" data-no-build-data="">
      <T ns="champions">Not enough games with this build for this list yet.</T>
    </p>
  );
}

/** A champion-wide section (its stats don't split by build), said in words while another build than the default is
 *  open: `others` lists the tabs it applies to. */
export function SameForEveryBuild({ others }: { others: string[] }) {
  const tab = useBuildTab();
  if (tab === null || !others.includes(tab)) return null;
  return (
    <p className="cp-follow-note" data-same-build="">
      <T ns="champions">{"Same as the main build: the stats don't split this by build."}</T>
    </p>
  );
}
