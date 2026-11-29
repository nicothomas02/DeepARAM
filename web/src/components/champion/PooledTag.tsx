"use client";

import { useT } from "@/components/I18n";

/** What "{patch}+" counts, on hover or tap (Nico 2026-11-28): builds, augments, items and spells pool earlier patches
 *  where a pick's results didn't change (weighted toward the live patch); the champion's own win rate, pick rate and
 *  tier use the live patch alone. A label, not a switch: the "{patch} only" view was removed (research/options-audit). */
export const POOLED_TIP =
  "{patch}+ means this patch's games plus earlier patches where a pick's results didn't change, weighted toward {patch}. It covers builds, augments, items and spells. Win rate, pick rate and tier use patch {patch} alone.";

export default function PooledTag({ patch }: { patch: string }) {
  const t = useT("champions");
  const tip = t(POOLED_TIP, { patch });
  return (
    <button type="button" className="aug-item-tag cp-pooled-tag" data-tip={tip} aria-description={tip}>
      {t("{patch}+", { patch })}
    </button>
  );
}
