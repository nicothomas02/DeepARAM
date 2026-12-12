"use client";

import type { ReactNode } from "react";
import { useT } from "@/components/I18n";
import type { AugmentContext } from "@/lib/augment-context";

// Small chips beside an augment's name on the champion page (Nico 2026-12-11: "something for each augment to display
// as context ... e.g. Blunt Force average gain on that champ next to name"): what the augment adds to the champion's AD,
// AP or HP at level 18 over real builds, each form of an augment that rolls one, and how it moves the champion's damage
// type in real games. Each names its numbers on hover, focus or tap; one chip on a narrow screen. Data is built on the
// server (lib/augment-context.ts), only this champion's rows reach the page.

const NS = "champions";
const TYPES = ["physical", "magic", "true"] as const;
const STAT_SCALE = { ad: 60, ap: 100, hp: 500 } as const; // a "large" gain of each, to pick the most telling ones
const STAT_LABEL = { ad: "AD", ap: "AP", hp: "HP" } as const;
type Stat = keyof typeof STAT_SCALE;

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;

/** The stats worth naming (AD 3+, AP 5+, HP 40+), largest first relative to a big gain of each, at most two. */
function topStats(s: Record<Stat, number>): Stat[] {
  const min = { ad: 3, ap: 5, hp: 40 };
  return (Object.keys(STAT_SCALE) as Stat[])
    .filter((k) => Math.abs(s[k]) >= min[k])
    .sort((x, y) => Math.abs(s[y]) / STAT_SCALE[y] - Math.abs(s[x]) / STAT_SCALE[x])
    .slice(0, 2);
}

function Chip({ tip, cls, children }: { tip: string; cls: string; children: ReactNode }) {
  // Not a <button>: the row is a link (the "+" and the Weapon of Destiny item handle their own clicks the same way).
  return (
    <span
      className={`tip-btn cp-aug-chip ${cls}`}
      role="img"
      tabIndex={0}
      data-no-link
      data-tip={tip}
      title={tip}
      aria-label={tip}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        (e.currentTarget as HTMLElement).focus();
      }}
    >
      {children}
    </span>
  );
}

function StatList({ s, keys }: { s: Partial<Record<Stat, number>>; keys: Stat[] }) {
  return (
    <>
      {keys.map((k) => (
        <span key={k} className="cp-aug-chip-stat">
          {signed(s[k] ?? 0)}
          <small data-s={k}>{STAT_LABEL[k]}</small>
        </span>
      ))}
    </>
  );
}

export default function AugmentChips({ c }: { c: AugmentContext }) {
  const t = useT(NS);
  const builds = (n: number, from: string) =>
    from === "holders" ? t("the average over {n} real builds of players who took it", { n }) : t("the average over {n} real builds of this champion", { n });
  const statText = (s: Partial<Record<Stat, number>>, keys: Stat[]) => keys.map((k) => `${signed(s[k] ?? 0)} ${STAT_LABEL[k]}`).join(", ");
  const chips: ReactNode[] = [];
  if (c.forms) {
    const big = c.forms.big;
    const keys = topStats({ ad: big.ad, ap: big.ap, hp: big.hp });
    const tip = t("Rolls a form each fight. Big: {big} at level 18, {builds}. Small: +{ah} ability haste and +{ms}% move speed.", {
      big: statText(big, keys),
      builds: builds(c.builds ?? 0, c.from ?? "all"),
      ah: c.forms.small.ah,
      ms: Math.round(c.forms.small.ms * 100),
    });
    chips.push(
      <Chip key="forms" tip={tip} cls="cp-aug-chip-forms">
        <b>{t("Big")}</b>
        <StatList s={big} keys={keys.slice(0, 1)} />
        <b>{t("Small")}</b>
        <span className="cp-aug-chip-stat">
          +{c.forms.small.ah}
          <small>{t("AH")}</small>
        </span>
      </Chip>,
    );
  }
  const mix = c.mix ?? c.sim?.mix;
  if (mix) {
    const est = !c.mix;
    let i = 0;
    for (let k = 1; k < 3; k++) if (Math.abs(mix.to[k] - mix.from[k]) > Math.abs(mix.to[i] - mix.from[i])) i = k;
    const d = Math.round((mix.to[i] - mix.from[i]) * 100);
    const type = t(TYPES[i] === "physical" ? "physical damage" : TYPES[i] === "magic" ? "magic damage" : "true damage");
    const v = { type, from: Math.round(mix.from[i] * 100), to: Math.round(mix.to[i] * 100), n: c.mix?.n ?? 0 };
    const tip = est
      ? `${EST} ${t("Estimated: share of this champion's damage that is {type}, {from}% without it, {to}% with it, on its most common build in the Simulator.", v)}`
      : t("Share of this champion's damage that is {type}: {from}% without it, {to}% with it, in {n} real games with it.", v);
    chips.push(
      <Chip key="mix" tip={tip} cls="cp-aug-chip-mix">
        {est && <i>{EST}</i>}
        <span className="cp-aug-chip-bar" aria-hidden="true">
          {mix.to.map((x, k) => (
            <span key={k} data-k={TYPES[k]} style={{ flexGrow: Math.max(x, 0.001) }} />
          ))}
        </span>
        <small data-s={TYPES[i]}>
          {signed(d)} {t(TYPES[i] === "physical" ? "phys" : TYPES[i])}
        </small>
      </Chip>,
    );
  }
  if (c.stat) {
    const keys = topStats(c.stat);
    if (keys.length)
      chips.push(
        <Chip key="stat" tip={t("{stats} at level 18, {builds}.", { stats: statText(c.stat, keys), builds: builds(c.builds ?? 0, c.from ?? "all") })} cls="cp-aug-chip-gain">
          <StatList s={c.stat} keys={keys} />
        </Chip>,
      );
  }
  const sim = c.sim;
  const where = t("on its most common build in the Simulator");
  if (sim?.dmg !== undefined) {
    const v = Math.round(sim.dmg * 100);
    chips.push(
      <Chip key="dmg" tip={`${EST} ${t("Estimated: damage per fight {v}% with it, {where}.", { v: signed(v), where })}`} cls={`cp-aug-chip-sim ${v >= 0 ? "up" : "down"}`}>
        <i>{EST}</i>
        <Glyph d={GLYPH.dmg} />
        {signed(v)}%
      </Chip>,
    );
  }
  if (sim?.heal !== undefined)
    chips.push(
      <Chip key="heal" tip={`${EST} ${t("Estimated: {v} healing and shielding per fight with it, {where}.", { v: signed(sim.heal), where })}`} cls={`cp-aug-chip-sim ${sim.heal >= 0 ? "up" : "down"}`}>
        <i>{EST}</i>
        <Glyph d={GLYPH.heal} />
        {signed(sim.heal)}
      </Chip>,
    );
  if (sim?.cc !== undefined)
    chips.push(
      <Chip key="cc" tip={`${EST} ${t("Estimated: {v} seconds of crowd control per fight with it, {where}.", { v: signed(sim.cc), where })}`} cls="cp-aug-chip-sim">
        <i>{EST}</i>
        <Glyph d={GLYPH.cc} />
        {signed(sim.cc)}s
      </Chip>,
    );
  if (!chips.length) return null;
  // Three at most: real numbers first, then the estimates.
  return <span className="cp-aug-chips">{chips.slice(0, 3)}</span>;
}

const EST = "≈";
// 16px glyphs in currentColor: damage (a burst), healing and shielding (a cross), crowd control (a chain link).
const GLYPH = {
  dmg: "M8 1.5l1.6 4.2 4.4-.9-3 3.3 3 3.3-4.4-.9L8 14.5l-1.6-4.2-4.4.9 3-3.3-3-3.3 4.4.9z",
  heal: "M6.5 2.5h3v4h4v3h-4v4h-3v-4h-4v-3h4z",
  cc: "M6.2 9.8a2.8 2.8 0 0 1 0-4l1.6-1.6a2.8 2.8 0 0 1 4 4l-.8.8M9.8 6.2a2.8 2.8 0 0 1 0 4l-1.6 1.6a2.8 2.8 0 0 1-4-4l.8-.8",
};
function Glyph({ d }: { d: string }) {
  return (
    <svg className="cp-aug-chip-ico" viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
      <path d={d} fill={d === GLYPH.cc ? "none" : "currentColor"} stroke="currentColor" strokeWidth={d === GLYPH.cc ? 1.6 : 0} strokeLinecap="round" />
    </svg>
  );
}
