"use client";

import { useT } from "./I18n";

// A build's badges (lib/build-badges.ts), after a champion's name on the Tier List and on the champion card's style tabs.
const WHY: Record<string, [string, string]> = {
  tech: ["Less played", "Fewer players build this, but it scores higher on DeepScore than the most played build."],
  low: ["Few games", "Fewer than 10,000 games behind this build, so its win rate could be off by about 1 point either way and its rank among this champion's builds is less certain."],
};

export default function BuildBadges({ badges }: { badges: string }) {
  const t = useT("tables");
  return (
    <>
      {badges
        .split(",")
        .filter((b) => WHY[b])
        .map((b) => (
          <small key={b} className={`build-badge build-badge-${b}`} title={t(WHY[b][1])}>
            {t(WHY[b][0])}
          </small>
        ))}
    </>
  );
}
