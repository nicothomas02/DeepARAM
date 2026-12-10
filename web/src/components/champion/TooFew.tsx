"use client";

import { useT } from "@/components/I18n";

/** "≈" in place of a win rate or boost from under 10 games (lib/stats.ts MIN_GAMES): too few to tell a gap from luck.
 *  The reason and the game count go to screen readers; on screen the amber pick rate beside it carries them
 *  (champion/FewPlayers.tsx TooFewPickRate). */
export default function TooFew({ n }: { n: number }) {
  const t = useT("tables");
  const label = `${t("Too few games")} (${n})`;
  return (
    <span className="cp-approx" aria-label={label} role="img">
      ≈
    </span>
  );
}
