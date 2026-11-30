import "server-only";
import { championPage, type ChampionPage } from "./champion-page";
import { champList } from "./champions";

// Badges on a champion's build styles (Nico 2026-11-30), on the champion card's style tabs and the Tier List's rows:
//   "tech": the default build (the best DeepScore, the card's first tab) is not the style most players build. Crit
//           Sylas, enchanter Senna: fewer people play it, it scores higher.
//   "low":  few games behind the build. Under LOW_GAMES its win rate's 95% range is wider than about ±1 point
//           (1.96 × √(0.25 / 10,000) ≈ 0.98), and a quarter of champions' build styles are closer together than
//           1.5 points (data/estimates/build_archetypes.json, 2026-11-30), so the order of its styles is less certain.
// Both follow the data: they're worked out again from each refresh.

export const LOW_GAMES = 10_000;

export type Badge = "tech" | "low";

/** Badges for each of a champion's build styles, by style, from its page's builds. */
export function styleBadges(builds: ChampionPage["builds"]): Record<string, Badge[]> {
  const usual = builds.filter((b) => !b.niche);
  const popular = usual.length > 1 ? usual.reduce((a, b) => (b.share > a.share ? b : a)) : null;
  const out: Record<string, Badge[]> = {};
  builds.forEach((b, i) => {
    const badges: Badge[] = [];
    if (i === 0 && popular && popular !== b && !b.niche) badges.push("tech");
    if (b.games > 0 && b.games < LOW_GAMES) badges.push("low");
    if (badges.length) out[b.style] = badges;
  });
  return out;
}

let all: Record<string, string> | null = null;

/** Every champion's badges for the Tier List, comma-separated: "Sylas" for its default build (the champion's row),
 *  "Sylas:ap" for each build row. */
export function tierBadges(): Record<string, string> {
  if (all) return all;
  const out: Record<string, string> = {};
  for (const { id } of champList()) {
    const p = championPage(id);
    if (!p || p.builds.length < 2) continue;
    const by = styleBadges(p.builds);
    for (const [style, b] of Object.entries(by)) out[`${id}:${style}`] = b.join(",");
    if (by[p.builds[0].style]) out[id] = by[p.builds[0].style].join(",");
  }
  return (all = out);
}
