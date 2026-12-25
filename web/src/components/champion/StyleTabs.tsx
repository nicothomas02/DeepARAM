"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { getParam, setParams } from "@/lib/url-state";
import { T, useLang, useNames, useT } from "@/components/I18n";
import DeepScore from "@/components/DeepScore";
import TipButton, { Mark, MarkIcon, type TipPart } from "@/components/TipButton";
import { STYLE_ICON } from "@/lib/build-labels";
import { shownTabs } from "@/lib/tab-shares";
import { tabIndexFor, tabListKeys } from "@/lib/tab-keys";

// Build style tabs on the champion card (lib/champion-page.ts builds). The server renders every panel; this only picks
// which one shows. Every tab shows in the bar, highest DeepScore first, projected (simulator-only) ones too (Nico
// 2026-12-06: no fold); `open` is the tab the card opens on (Recommended's). Each tab reads [style icon] [style name] [DeepScore ring] [share of games], with small focusable
// markers for Recommended, niche and estimated (Nico 2026-12-05). Every player tab has a DeepBuild | Popular toggle
// (Nico 2026-12-24): DeepBuild (the default) is the best path by DeepScore, Popular the one most players build, the same
// path with a line saying so where they match. Where the
// simulator's path is only projected (real games too few to test it), the toggle reads DeepBuild | Projected instead.
// `param`: a link's ?<param>=<tab key> opens that tab (the Tier List's build rows link ?build=ap); a tab's `keys` open it
// too, and its popular key opens it on Popular (the old Recommended / Most popular tabs' ?build=recommended|popular).
// Elements inside a panel with data-goto-build="<key>" switch to that tab (TipButton goto).
export type BuildTab = {
  key: string;
  keys?: string[];
  label: string;
  style?: string | null;
  score?: number;
  share?: number;
  /** Games behind the share (the share of the champion's games), shown beside it where the row has room. */
  games?: number;
  /** Few games behind it (under LOW_GAMES): the share reads amber, as the Tier List's pick rate does. */
  few?: boolean;
  marks?: { kind: string; parts: TipPart[] }[];
  /** A played variant's signature item (Yunara's on-hit build around Sword of the Blossoming Dawn): drawn after the name
   *  as "+ [item]". */
  variant?: { id: number; name: string; icon: string | null };
  /** Augments the tab's style relies on (lib/tab-augments.ts): a "!" before the tab lists them on hover, focus or tap.
   *  `all`: it needs every one (a Hybrid tab's pair), else any one of them. */
  needs?: { all: boolean; augments: { id: number; name: string; icon: string }[] };
  /** A projected playstyle: the simulator's best build for a style no player build covers (lib/fun-builds.ts). */
  projected?: boolean;
  panel: ReactNode;
  /** The Popular side of the tab's DeepBuild | Popular toggle; no toggle without it. `projected`: the other side is the
   *  simulator's untested path, so the button reads Projected with the estimated icon. No `panel`: most players build
   *  the DeepBuild's own path, so Popular shows the same panel and says so (the switch stays on every tab). */
  popular?: { panel?: ReactNode; key?: string; projected?: boolean };
};

export const BUILD_TAB_EVENT = "cp-build-tab";

export default function StyleTabs({ tabs, param, open, other }: { tabs: BuildTab[]; param?: string; open?: string; other?: { share: number; games?: number } }) {
  const first = Math.max(0, tabs.findIndex((t) => t.key === open));
  const [on, setOn] = useState(first);
  // Projected tabs and real ones under 1% of play wait behind "See more" (Nico 2026-12-11); display only.
  const { shown } = shownTabs(tabs, tabs[first]?.key);
  const [more, setMore] = useState(false);
  const tr = useT("champions");
  const lang = useLang();
  const compact = (n: number) => new Intl.NumberFormat(lang, { notation: "compact", maximumFractionDigits: 1 }).format(n);
  const [popular, setPopular] = useState<Record<string, boolean>>({});
  // A picked tab goes into the address (replaceState, no extra Back step), so Back from an item or augment page
  // reopens the build that was showing, and a copied link opens it too. The tab the card opens on needs no param.
  const keep = (i: number, pop = false) => {
    if (!param) return;
    const t = tabs[i];
    setParams({ [param]: pop ? (t.popular?.key ?? t.key) : i === first ? null : t.key });
  };
  const pick = (i: number) => {
    setOn(i);
    keep(i, !!popular[tabs[i].key]);
  };
  const pickPath = (key: string, pop: boolean) => {
    setPopular((p) => ({ ...p, [key]: pop }));
    keep(on, pop);
  };
  const names = useNames();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!param) return;
    const v = getParam(param);
    if (!v) return;
    const i = tabs.findIndex((t) => t.key === v || t.keys?.includes(v) || t.popular?.key === v);
    if (i < 0) return;
    setOn(i);
    setMore(true);
    if (tabs[i].popular?.key === v) setPopular((p) => ({ ...p, [tabs[i].key]: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once from the link
  }, [param]);
  // Sections outside the tabs that follow the build (the card's augment box) listen for this.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(BUILD_TAB_EVENT, { detail: tabs[on]?.key }));
  }, [on, tabs]);
  const goto = (e: MouseEvent) => {
    const k = (e.target as Element).closest?.("[data-goto-build]")?.getAttribute("data-goto-build");
    const i = k ? tabs.findIndex((t) => t.key === k) : -1;
    if (i < 0) return;
    setMore(true);
    pick(i);
    root.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  return (
    <div className="cp-style-tabs" ref={root} data-on={tabs[on]?.key} onClick={goto}>
      <div className="cp-style-tablist" role="tablist" onKeyDown={(e) => tabListKeys(e, { activate: true })}>
        {tabs.map((t, i) => (
          <div key={t.key} className={`cp-tab${i === on ? " on" : ""}${t.projected ? " projected" : ""}${i === 0 && tabs.length > 1 && (tabs[1].score ?? -1) > (t.score ?? -1) ? " cp-tab-lead" : ""}`} data-style={t.style ?? undefined} hidden={!more && !shown.has(t.key) && i !== on}>
            {t.needs && t.needs.augments.length > 0 && <NeedsMark needs={t.needs} tab={t.key} />}
            <button type="button" role="tab" id={`build-tab-${t.key}`} aria-selected={i === on} tabIndex={tabIndexFor(i === on)} aria-controls={`build-panel-${t.key}`} onClick={() => pick(i)}>
              {t.style && STYLE_ICON[t.style] && (
                // eslint-disable-next-line @next/next/no-img-element -- a 16px local icon
                <img className="cp-tab-style" src={STYLE_ICON[t.style]} alt="" width={16} height={16} />
              )}
              <span className="cp-tab-name">
                <T ns="champions">{t.label}</T>
              </span>
              {t.variant?.icon && (
                <span className="cp-tab-variant">
                  +{/* eslint-disable-next-line @next/next/no-img-element -- a 16px local icon */}
                  <img src={t.variant.icon} alt={names("items", t.variant.id, t.variant.name)} width={16} height={16} />
                </span>
              )}
              {t.score !== undefined && <DeepScore value={t.score} static floor />}
              {t.share !== undefined && (
                <small
                  className={t.few ? "cp-tab-share few-games" : "cp-tab-share"}
                  title={t.games !== undefined ? `${tr("{n} games", { n: t.games.toLocaleString(lang) })}${t.few ? ` · ${tr("Few games")}` : ""}` : undefined}
                >
                  {fmtShare(t.share)}
                  {t.games !== undefined && <span className="cp-tab-games"> · {compact(t.games)}</span>}
                </small>
              )}
            </button>
            {(t.marks ?? []).map((m) => (
              <Mark key={m.kind} kind={m.kind} parts={m.parts} />
            ))}
          </div>
        ))}
        {!more && tabs.length > shown.size && (
          <button type="button" className="cp-tab-more-btn" onClick={() => setMore(true)} aria-label={tr("See more builds: {n}", { n: tabs.length - shown.size })}>
            +{tabs.length - shown.size}
          </button>
        )}
        {other && (more || tabs.length <= shown.size) && (
          <small className="cp-tab-other" title={other.games !== undefined ? tr("{n} games", { n: other.games.toLocaleString(lang) }) : undefined}>
            <T ns="champions">Other</T> {fmtShare(other.share)}
            {other.games !== undefined && <span className="cp-tab-games"> · {compact(other.games)}</span>}
          </small>
        )}
      </div>
      {tabs.map((t, i) => {
        const pop = !!t.popular && !!popular[t.key];
        return (
          <div key={t.key} id={`build-panel-${t.key}`} role="tabpanel" aria-labelledby={`build-tab-${t.key}`} hidden={i !== on} className="cp-style-panel cp-style-whole">
            {t.popular && (
              <div className="cp-path-toggle" role="group" aria-label={t.popular.projected ? "DeepBuild | Projected" : "DeepBuild | Popular"}>
                <TipButton named className={pop ? undefined : "on"} pressed={!pop} parts={[{ t: "Best by DeepScore, checked in real games and the simulator." }]} onClick={() => pickPath(t.key, false)}>
                  DeepBuild
                </TipButton>
                {t.popular.projected ? (
                  <TipButton named className={pop ? "on cp-path-projected" : "cp-path-projected"} pressed={pop} parts={[{ t: "The simulator's path, not tested in real games yet." }]} onClick={() => pickPath(t.key, true)}>
                    <MarkIcon kind="estimated" />
                    <T ns="champions">Projected</T>
                  </TipButton>
                ) : (
                  <TipButton named className={pop ? "on" : undefined} pressed={pop} parts={[{ t: "What most players build." }]} onClick={() => pickPath(t.key, true)}>
                    <T ns="champions">Popular</T>
                  </TipButton>
                )}
              </div>
            )}
            {t.popular && t.popular.panel === undefined ? (
              <>
                {pop && (
                  <p className="cp-path-same" role="status">
                    <T ns="champions">Most players build this same path.</T>
                  </p>
                )}
                <div className="cp-path">{t.panel}</div>
              </>
            ) : t.popular ? (
              <>
                <div className="cp-path" hidden={pop}>
                  {t.panel}
                </div>
                <div className="cp-path" hidden={!pop}>
                  {t.popular.panel}
                </div>
              </>
            ) : (
              t.panel
            )}
          </div>
        );
      })}
    </div>
  );
}

/** A tab's share of games: whole percent, one decimal under 10%, "<1%" under 1%. */
function fmtShare(s: number): string {
  const p = s * 100;
  return p < 1 ? "<1%" : p < 10 ? `${p.toFixed(1)}%` : `${Math.round(p)}%`;
}

// The "!" before a tab whose style relies on certain augments (Nico 2026-12-07: "add an '!' in front of build tabs
// that rely on specific augment(s) like ap qiyana needing overloaded/escapade"): the augments' icons and names open
// under the tab row on hover, focus or tap; the aria-label says the same.
function NeedsMark({ needs, tab }: { needs: NonNullable<BuildTab["needs"]>; tab: string }) {
  const t = useT("champions");
  const names = useNames();
  const lead = t(needs.all ? "Relies on both augments" : "Relies on one of these augments");
  const list = needs.augments.map((a) => names("augments", a.id, a.name));
  const id = `build-needs-${tab}`;
  return (
    <>
      <button type="button" className="cp-needs" aria-label={`${lead}: ${list.join(", ")}`} aria-describedby={id}>
        !
      </button>
      <span className="cp-needs-tip" id={id} role="tooltip">
        <b>{lead}</b>
        {needs.augments.map((a, i) => (
          <span key={a.id} className="cp-needs-aug">
            {/* eslint-disable-next-line @next/next/no-img-element -- a 20px local icon */}
            <img src={a.icon} alt="" width={20} height={20} loading="lazy" />
            {list[i]}
          </span>
        ))}
      </span>
    </>
  );
}

