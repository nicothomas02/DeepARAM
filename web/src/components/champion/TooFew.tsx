"use client";

import { useT } from "@/components/I18n";

/** "≈" in place of a win rate or boost from under 10 games (lib/stats.ts MIN_GAMES): too few to tell a gap from luck.
 *  The reason and the game count show on hover and to screen readers. */
export default function TooFew({ n }: { n: number }) {
  const t = useT("tables");
  const label = `${t("Too few games")} (${n})`;
  return (
    <span className="cp-approx" title={label} aria-label={label} role="img">
      ≈
    </span>
  );
}
