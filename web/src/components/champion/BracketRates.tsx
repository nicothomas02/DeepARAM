"use client";

import { useT } from "@/components/I18n";
import { BRACKET_LABEL, type BracketKey } from "@/lib/bracket-pref";
import { patchName } from "@/lib/patch-name";

/** The champion's win rate in each skill bracket, as information above the Augments list. It used to be a switch that
 *  re-ranked augments by bracket; that was removed (Nico 2026-11-28, research/options-audit: +0.02 pts per offer when
 *  the live patch had bracket tables, and 16.23 has none). `borrowed`: the patch the win rates come from when the live
 *  one has none yet. */
export default function BracketRates({
  rates,
  borrowed,
}: {
  rates: Partial<Record<Exclude<BracketKey, "all">, [number, number]>>;
  borrowed: string | null;
}) {
  const t = useT("tier-list");
  const keys = (Object.keys(BRACKET_LABEL) as BracketKey[]).filter((k): k is Exclude<BracketKey, "all"> => k !== "all" && !!rates[k as Exclude<BracketKey, "all">]);
  if (!keys.length) return null;
  const help =
    t("Skill brackets come from a rating built from game results, not official ranks.") +
    (borrowed ? " " + t("This patch has no skill bracket numbers yet, so they come from patch {patch}.", { patch: patchName(borrowed) }) : "");
  return (
    <div className="cp-brackets" aria-label={t("Skill bracket")}>
      <span className="cp-brackets-h" title={help}>
        {t("Skill bracket")}
        {borrowed && <small> ({patchName(borrowed)})</small>}
      </span>
      {keys.map((k) => (
        <span key={k} className="cp-brackets-rate">
          <small>{t(BRACKET_LABEL[k])}</small> <b>{(rates[k]![0] * 100).toFixed(1)}%</b>
        </span>
      ))}
    </div>
  );
}
