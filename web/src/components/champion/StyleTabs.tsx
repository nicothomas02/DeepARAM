"use client";

import { useEffect, useState, type ReactNode } from "react";
import { getParam } from "@/lib/url-state";
import { T } from "@/components/I18n";
import BuildBadges from "@/components/BuildBadges";
import { ARCH_LABEL, STYLE_ICON } from "@/lib/build-labels";

// Build style tabs on the champion card (lib/build-plan.ts styleCores): one tab per real style, e.g. Tank and AP
// for Alistar-like champions. The server renders every panel; this only picks which one shows.
// `whole`: the tabs switch the whole card (every tile), so each panel lays its tiles out like the card itself.
// `param`: a link's ?<param>=<tab key> opens that tab (the Tier List's build rows link ?build=ap).
export default function StyleTabs({ tabs, whole = false, param }: { tabs: { key: string; label: string; share: string; note?: string; badges?: string; style?: string | null; named?: boolean; panel: ReactNode }[]; whole?: boolean; param?: string }) {
  const [on, setOn] = useState(0);
  useEffect(() => {
    if (!param) return;
    const i = tabs.findIndex((t) => t.key === getParam(param));
    if (i >= 0) setOn(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once from the link
  }, [param]);
  return (
    <div className="cp-style-tabs">
      <div className="cp-style-tablist" role="tablist">
        {tabs.map((t, i) => (
          <button key={t.key} type="button" role="tab" aria-selected={i === on} className={i === on ? "on" : undefined} onClick={() => setOn(i)}>
            {t.style && STYLE_ICON[t.style] && (
              // eslint-disable-next-line @next/next/no-img-element -- a 16px local icon
              <img className="cp-tab-style" src={STYLE_ICON[t.style]} alt={ARCH_LABEL[t.style] ?? t.style} title={ARCH_LABEL[t.style] ?? t.style} width={16} height={16} />
            )}
            <T ns="champions">{t.label}</T>
            {/* Most popular names its build type too (Nico 2026-12-05: "have most popular show build type name too"). */}
            {t.named && t.style && (
              <>
                {" · "}
                <T ns="champions">{ARCH_LABEL[t.style] ?? t.style}</T>
              </>
            )}
            {t.badges && <BuildBadges badges={t.badges} />}{" "}
            <small>
              {t.share}
              {t.note && (
                <>
                  {" "}
                  <T ns="champions">{t.note}</T>
                </>
              )}
            </small>
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div key={t.key} role="tabpanel" hidden={i !== on} className={whole ? "cp-style-panel cp-style-whole" : "cp-style-panel"}>
          {t.panel}
        </div>
      ))}
    </div>
  );
}
