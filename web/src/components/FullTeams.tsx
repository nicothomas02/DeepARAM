/* eslint-disable @next/next/no-img-element -- small local icons */
"use client";

import Link from "@/components/Link";
import { useState } from "react";
import type { TeamRow, TeamShape } from "@/lib/teams";
import { tagStyle, type TagInfo } from "@/lib/tag-info";
import { TEAM_SHAPE_DEEPSCORE_HELP } from "@/lib/deepscore";
import DeepScore from "./DeepScore";
import { useNames, useT } from "./I18n";

// The Tier List's Full teams view (lib/teams.ts): the strongest five-champion teams, all projected. Each row shows the
// five champions and how much of the team's strength comes from the champions themselves versus how they work
// together. No projected win rate: summed pair synergies likely overstate whole teams.

type Shapes = { shapes: TeamShape[]; teams: number; minGames: number };

export default function FullTeams({ data, shapes, tagInfo }: { data: TeamRow[]; shapes?: Shapes; tagInfo?: TagInfo }) {
  const t = useT("tier-list");
  const tc = useT("champions");
  const names = useNames();
  // Lean by default (Nico, 2026-11-24): the top 10, the rest behind a button.
  const [all, setAll] = useState(false);
  // Two lists: strongest by data alone, or team shapes from real games (2026-12-05): what whole teams built a certain
  // way won. The With a frontline list was dropped (Nico 2026-12-11): the main list already holds frontliners.
  const [shape, setShape] = useState(false);
  const hasShapes = !!shapes?.shapes.length;
  const rows = data;
  const shown = all ? rows : rows.slice(0, 10);
  const lists = hasShapes && (
    <div className="seg ft-lists" role="group" aria-label={t("Full teams")}>
      <button type="button" aria-pressed={!shape} onClick={() => setShape(false)}>
        {t("Strongest by data")}
      </button>
      <button type="button" aria-pressed={shape} onClick={() => setShape(true)}>
        {t("Team shapes")}
      </button>
    </div>
  );
  if (shape && shapes && hasShapes)
    return (
      <div className="full-teams">
        {lists}
        <TeamShapes {...shapes} info={tagInfo ?? {}} />
      </div>
    );
  return (
    <div className="full-teams">
      <p className="patch-note subtab-note">
        {t(
          "Projected: no game records whole teams, so these come from how each champion does plus how each pair of them does together. Read them as ideas to try, not records.",
        )}
      </p>
      {lists}
      <ol className="ft-list">
        {shown.map((r, i) => {
          const own = Math.round(r.fromChampions * 100);
          const name = (a: string) => names("champions", a, r.english[a] ?? a);
          return (
            <li key={r.champions.join()} className="ft-row">
              <span className="ft-rank">#{i + 1}</span>
              <span className="ft-champs">
                {r.champions.map((a) => (
                  <Link key={a} href={`/champions/${a}`} className="ft-champ" title={name(a)}>
                    <img src={`/icons/champions/${a}.webp`} alt="" width={40} height={40} loading="lazy" />
                    <small>{name(a)}</small>
                  </Link>
                ))}
              </span>
              <span className="ft-split">
                <span className="ft-bar" aria-hidden="true">
                  <span className="ft-own" style={{ width: `${own}%` }} />
                </span>
                <small>
                  {t("{own}% champions · {syn}% synergy", { own: String(own), syn: String(100 - own) })}
                </small>
                {r.bestPair && (
                  <small className="ft-pair">
                    {t("Best pair: {a} + {b}", { a: name(r.bestPair[0]), b: name(r.bestPair[1]) })}
                  </small>
                )}
              </span>
              <small className="ft-tag">{t("Projected")}</small>
              {/* The team as Your team in the Simulator's 5v5 (SimFight reads ?allies=); an icon, its name on hover. */}
              <Link
                className="ft-sim"
                href={`/simulator?size=5&allies=${r.champions.join(",")}`}
                aria-label={t("Simulate this team")}
                title={t("Simulate this team")}
                data-tip={t("Simulate this team")}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
                  <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />
                </svg>
              </Link>
            </li>
          );
        })}
      </ol>
      {rows.length > 10 && (
        <button type="button" className="ft-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? tc("Show fewer") : tc("Show all {n}", { n: rows.length })}
        </button>
      )}
    </div>
  );
}

// Real team shapes (lib/teams.ts teamShapes): frontliners, a Marksman, a Controller, as tag chips in the tags' own
// colours; a missing one shows faded. "Teams like this won", never "this shape wins": the shape may only come with
// stronger champions.
// Orders for the shapes: DeepScore by default (Nico 2026-12-06), most played, or raw win rate (the old order).
const SHAPE_ORDERS = [
  ["score", "DeepScore"],
  ["games", "Most popular"],
  ["win", "Win rate"],
] as const;
type ShapeOrder = (typeof SHAPE_ORDERS)[number][0];

function TeamShapes({ shapes: given, teams, minGames, info }: Shapes & { info: TagInfo }) {
  const t = useT("tier-list");
  const tc = useT("champions");
  const tr = useT("tags");
  const names = useNames();
  const [order, setOrder] = useState<ShapeOrder>("score");
  // lib/teams.ts hands them over best DeepScore first.
  const shapes =
    order === "score"
      ? given
      : [...given].sort((a, b) => (order === "games" ? b.games - a.games || b.deepScore - a.deepScore : b.winRate - a.winRate || b.games - a.games));
  const chip = (tag: string, on: boolean, label: string) => (
    <span
      className={on ? "arch-tag" : "arch-tag ts-off"}
      data-kind="class"
      tabIndex={0}
      style={info[tag] ? tagStyle(info[tag].color) : undefined}
      data-tip={on ? label : t("None: {tag}", { tag: label })}
      aria-label={on ? label : t("None: {tag}", { tag: label })}
    >
      {label}
    </span>
  );
  // The bar spans 30% to 65% won, so a 39% shape reads clearly shorter than a 55% one.
  const bar = (p: number) => Math.round(Math.min(1, Math.max(0, (p - 0.3) / 0.35)) * 100);
  return (
    <>
      <p className="patch-note subtab-note">
        {t("From {n} whole teams in real games. Teams built like this won this often; that doesn't mean the shape is why. Shapes with fewer than {min} games are left out.", {
          n: teams.toLocaleString(),
          min: String(minGames),
        })}
      </p>
      <div className="seg ts-order" role="group" aria-label={t("Team shapes")}>
        {SHAPE_ORDERS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={order === k} onClick={() => setOrder(k)}>
            {tc(label)}
          </button>
        ))}
      </div>
      <ol className="ft-list ts-list">
        {shapes.map((s) => {
          const front = s.frontline >= 2 ? t("Frontline ×2+") : s.frontline === 1 ? t("Frontline ×1") : t("Frontline");
          return (
            <li key={`${s.frontline}${s.marksman}${s.controller}`} className="ft-row ts-row">
              <DeepScore value={s.deepScore} edge={s.edge} help={TEAM_SHAPE_DEEPSCORE_HELP} />
              <span className="arch-tags ts-tags">
                {chip("Tank", s.frontline > 0, front)}
                {chip("Marksman", s.marksman, tr("Marksman"))}
                {chip("Controller", s.controller, tr("Controller"))}
              </span>
              <span className="ts-won" title={t("Teams like this won {p}% (± {r} points, 95% range) of {n} games", { p: (s.winRate * 100).toFixed(1), r: (s.range * 100).toFixed(1), n: s.games.toLocaleString() })}>
                <span className="ft-bar" aria-hidden="true">
                  <span className="ft-own" style={{ width: `${bar(s.winRate)}%` }} />
                </span>
                <small>{t("Teams like this won {p}%", { p: (s.winRate * 100).toFixed(1) })}</small>
                <small className="ts-n">{t("{n} games", { n: s.games.toLocaleString() })}</small>
              </span>
              {/* Like Full teams' play icon (Nico 2026-12-23): the most popular five that fit the shape (lib/teams.ts
                  popularFive) as Your team in the Simulator's 5v5, the five named on hover. */}
              {s.popular.length === 5 &&
                (() => {
                  const label = t("Simulate a popular team like this: {names}", {
                    names: s.popular.map((a) => names("champions", a, s.english[a] ?? a)).join(", "),
                  });
                  return (
                    <Link className="ft-sim" href={`/simulator?size=5&allies=${s.popular.join(",")}`} aria-label={label} title={label} data-tip={label}>
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
                        <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />
                      </svg>
                    </Link>
                  );
                })()}
            </li>
          );
        })}
      </ol>
    </>
  );
}
