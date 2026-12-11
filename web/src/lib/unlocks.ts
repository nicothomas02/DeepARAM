import "server-only";
import championIds from "@/data/champion-ids.json";
import { readRepoJson } from "./repo-data";

type NicheSim = { champions: Record<string, Record<string, { sim: number; by: Record<string, number | null> }>> };
let cache: NicheSim["champions"] | null = null;

/**
 * A niche or played-style build tab's "Unlocks with" augments (Nico 2026-12-05): its trigger augments (players who take
 * one switch to the style, data/estimates/niche_builds.json) with which the simulator projects the style at least even
 * with the champion's main build (data/estimates/niche_sim.json `by`: the style's first six items vs the main build's,
 * with that augment alone), best first. Empty when none closes the gap. Estimated: no real games give a style's
 * DeepScore with one augment taken, so the gap is the simulator's.
 */
export function unlocksFor(alias: string, style: string, triggers: number[]): { augment: number; sim: number }[] {
  cache ??= readRepoJson<NicheSim>("data/estimates/niche_sim.json")?.champions ?? {};
  const row = cache[String((championIds as Record<string, number>)[alias])]?.[style];
  if (!row) return [];
  return triggers
    .flatMap((augment) => {
      const sim = row.by[String(augment)];
      return typeof sim === "number" && sim >= 0 ? [{ augment, sim }] : [];
    })
    .sort((a, b) => b.sim - a.sim);
}

/** Whether the simulator has a niche or played style behind the champion's main build with no augment
 *  (data/estimates/niche_sim.json `by["0"]`, else its `sim`); false when the style isn't projected. */
export function behindAlone(alias: string, style: string): boolean {
  cache ??= readRepoJson<NicheSim>("data/estimates/niche_sim.json")?.champions ?? {};
  const row = cache[String((championIds as Record<string, number>)[alias])]?.[style];
  if (!row) return false;
  const alone = row.by["0"];
  return (typeof alone === "number" ? alone : row.sim) < 0;
}
