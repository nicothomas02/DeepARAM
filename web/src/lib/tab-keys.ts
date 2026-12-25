import type { KeyboardEvent } from "react";

// The arrow keys on a row of tabs (WAI-ARIA tabs pattern, 2026-12-25): Left and Right move to the previous and next
// tab, wrapping at the ends (mirrored right to left), Home and End to the first and last. Put it on the role="tablist"
// element as onKeyDown, and give the selected tab tabIndex 0 and the others -1 (tabIndexFor), so the row is one Tab
// stop. Tabs that are hidden (StyleTabs' "See more") or disabled are skipped.
// `activate`: the tab that gets the focus is picked too (a click), for panels that show at once. Without it the focus
// moves and Enter or Space picks, for tabs whose panels load work or add a Back step (SubTabs: the Simulator's Fight
// tab loads the 3D replay).

const TAB = '[role="tab"]';

export function tabListKeys(e: KeyboardEvent<HTMLElement>, { activate = false }: { activate?: boolean } = {}) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const row = e.currentTarget;
  const tab = (e.target as Element).closest?.<HTMLElement>(TAB);
  if (!tab || !row.contains(tab)) return;
  const tabs = [...row.querySelectorAll<HTMLElement>(TAB)].filter(
    (t) => t.getClientRects().length > 0 && !(t as HTMLButtonElement).disabled && t.getAttribute("aria-disabled") !== "true",
  );
  const at = tabs.indexOf(tab);
  if (at < 0 || !tabs.length) return;
  const rtl = getComputedStyle(row).direction === "rtl";
  const step = e.key === "ArrowRight" ? (rtl ? -1 : 1) : e.key === "ArrowLeft" ? (rtl ? 1 : -1) : 0;
  const next = step ? tabs[(at + step + tabs.length) % tabs.length] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1] : null;
  if (!next) return;
  e.preventDefault();
  if (next === tab) return;
  next.focus();
  if (activate) next.click();
}

/** The roving tabindex: only the selected tab is in the Tab order. */
export const tabIndexFor = (selected: boolean) => (selected ? 0 : -1);
