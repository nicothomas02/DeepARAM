"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { buzz } from "@/lib/haptics";
import { setParams } from "@/lib/url-state";
import { useT } from "./I18n";

// In-page tabs. Panels are rendered on the server and this only switches which is visible,
// except `lazy` ones, which mount the first time they're opened (so they can load their own data then), and
// `deferred` ones, which only mount in the browser once opened: a deferred first tab is still rendered on the server
// and shows at once, but a link to another tab doesn't start its work (the Simulator's Fight tab loaded
// the 3D replay's models behind a Leaderboards link, about 10 MB on a desktop).
// With `ns`, tab labels are translated from that namespace. Tabs marked `more` sit in a "More" list at the end of the
// row (Nico 2026-11-30: small tabs under a More menu), which shows the open one's name while it's open.
export default function SubTabs({
  tabs,
  ns,
  param = "tab",
  clears = [],
}: {
  tabs: {
    id: string;
    label: string;
    content: React.ReactNode;
    lazy?: boolean;
    /** Other ?tab= values that open this tab: views inside it that keep their own links (Headliners). */
    aliases?: string[];
    /** In the "More" list instead of the row. */
    more?: boolean;
    /** Mounted in the browser only once opened; rendered on the server when it is the first tab (see above). */
    deferred?: boolean;
  }[];
  ns?: string;
  /** The address's key for the open tab: tabs inside another tab's panel use their own (the Simulator's leaderboards
   *  keep their stat in ?stat=). */
  param?: string;
  /** Other keys that belong to the tab being left, dropped from the address on switching tabs. */
  clears?: string[];
}) {
  const tr = useT(ns);
  const label = (l: string) => (ns ? tr(l) : l);
  const [active, setActive] = useState(tabs[0]?.id);
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  // False until the address has been read: until then the first tab shows, as the server rendered it.
  const [synced, setSynced] = useState(false);
  useEffect(() => {
    if (synced && active) setOpened((s) => (s.has(active) ? s : new Set(s).add(active)));
  }, [active, synced]);
  // ?tab=<id> opens that tab, so links from the home page and search land on the right one.
  // Each tab is a Back step: Back and Forward reopen the tab the address names.
  useEffect(() => {
    const sync = () => {
      // Case-insensitive: a hand-typed or shared ?tab=AUGMENTS opened Champions instead (walkthrough 2026-12-11).
      const want = new URLSearchParams(location.search).get(param)?.toLowerCase();
      const same = (id: string) => id.toLowerCase() === want;
      const hit = want ? tabs.find((t) => same(t.id) || t.aliases?.some(same)) : undefined;
      setActive(hit?.id ?? tabs[0]?.id);
      setSynced(true);
    };
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("deeparam-tab-url", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("deeparam-tab-url", sync);
    };
  }, [tabs, param]);
  // On a phone the tab row scrolls sideways: keep the open tab in view (a deep link to the last tab used to land with
  // it off screen). Only the row scrolls, never the page.
  const list = useRef<HTMLDivElement>(null);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const moreMenu = useRef<HTMLDivElement>(null);
  const [menuAt, setMenuAt] = useState<{ top: number; left: number } | null>(null);
  const main = tabs.filter((t) => !t.more);
  const extra = tabs.filter((t) => t.more);
  const openExtra = extra.find((t) => t.id === active);
  // The row scrolls sideways on narrow screens, so the list is placed with fixed coordinates under the button
  // (as the header's More menu does), and closes on a click elsewhere, Escape, scrolling or resizing.
  useEffect(() => {
    if (!menuAt) return;
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!moreBtn.current?.contains(n) && !moreMenu.current?.contains(n)) setMenuAt(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (setMenuAt(null), moreBtn.current?.focus());
    const close = () => setMenuAt(null);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close);
    };
  }, [menuAt]);
  const choose = (t: (typeof tabs)[number]) => {
    if (t.id !== active) buzz("step");
    setActive(t.id);
    setMenuAt(null);
    // Search and sort belong to the tab they were set on.
    setParams({
      [param]: t.id === tabs[0]?.id ? null : t.id,
      q: null,
      sort: null,
      ...(t.id !== active ? Object.fromEntries(clears.map((k) => [k, null])) : {}),
    }, { push: true });
  };
  useEffect(() => {
    const row = list.current;
    const tab = row?.querySelector<HTMLElement>(`#tab-${CSS.escape(active ?? "")}`) ?? (openExtra ? moreBtn.current : null);
    if (!row || !tab || row.scrollWidth <= row.clientWidth) return;
    const left = tab.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
    if (left < row.scrollLeft || left + tab.offsetWidth > row.scrollLeft + row.clientWidth)
      row.scrollTo({ left: Math.max(0, left - (row.clientWidth - tab.offsetWidth) / 2) });
  }, [active, openExtra]);
  return (
    <div className="subtabs">
      <Suspense fallback={null}>
        <UrlTab param={param} />
      </Suspense>
      <div className="subtab-list" role="tablist" ref={list}>
        {main.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={active === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => choose(t)}
          >
            {label(t.label)}
          </button>
        ))}
        {extra.length > 0 && (
          <button
            ref={moreBtn}
            type="button"
            role="tab"
            id="tab-more"
            className="subtab-more"
            aria-selected={Boolean(openExtra)}
            aria-haspopup="true"
            aria-expanded={Boolean(menuAt)}
            onClick={() => {
              if (menuAt) return setMenuAt(null);
              const r = moreBtn.current!.getBoundingClientRect();
              setMenuAt({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left, window.innerWidth - 328)) });
            }}
          >
            {openExtra ? label(openExtra.label) : label("More")}
            <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
              <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
      </div>
      {menuAt && (
        <div ref={moreMenu} className="nav-menu subtab-menu" style={menuAt}>
          {extra.map((t) => (
            <button key={t.id} type="button" aria-current={active === t.id ? "page" : undefined} onClick={() => choose(t)}>
              <b>{label(t.label)}</b>
            </button>
          ))}
        </div>
      )}
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" id={`panel-${t.id}`} aria-labelledby={t.more ? "tab-more" : `tab-${t.id}`} hidden={active !== t.id}>
          {(opened.has(t.id) || (!t.lazy && (!t.deferred || (!synced && t.id === active)))) && t.content}
        </div>
      ))}
    </div>
  );
}

// The open tab follows the address on every in-site navigation too: a plain /tier-list link clicked while Fun builds
// is open changed the address but left Fun builds selected (Nico 2026-12-05). useSearchParams sees router links and
// history.pushState alike; it sits in its own Suspense boundary so the prerendered panels don't wait for it.
function UrlTab({ param }: { param: string }) {
  const tab = useSearchParams().get(param);
  useEffect(() => {
    dispatchEvent(new Event("deeparam-tab-url"));
  }, [tab]);
  return null;
}
