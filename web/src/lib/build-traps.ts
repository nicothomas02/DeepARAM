import { tierOfScore } from "./deepscore-scale";

// Build-trap tag on champion build tabs (players' ask, 2026-12-21 thread "Add augment pool tracker and Myth or Real"):
// a real style many players build that wins clearly less than the champion's default build. Only styles read from
// players' own games (not niche or played estimates, whose game counts mean something else), at least TRAP_SHARE of
// the champion's builds and TRAP_MIN_GAMES games, and the whole 95% range of the gap at least TRAP_POINTS below the
// default. On 16.24: about 20 tabs (Senna crit, Kayle on-hit, Ashe AP, Volibear tank...). The tag never
// hides a tab (every real playstyle keeps one, Nico 2026-12-05). No trap on a tab whose own DeepScore is S tier:
// the tab already rates it top tier, so "trap" would contradict it (Nico 2026-12-21 "Remove" on Kayle On-hit, 77).
export const TRAP_SHARE = 0.05;
export const TRAP_MIN_GAMES = 1000;
export const TRAP_POINTS = 0.02;

type Tab = { niche?: boolean; share: number; games: number; winRate: number };

export function buildTrap(b: Tab, main: Tab | undefined, score?: number): { points: number } | null {
  if (score !== undefined && tierOfScore(score) === "S") return null;
  // `main` is the tab the card opens on; compared by identity (the card-holder build can be another tab).
  if (!main || b === main || b.niche || main.niche) return null;
  if (b.share < TRAP_SHARE || b.games < TRAP_MIN_GAMES || !main.games) return null;
  if (!Number.isFinite(b.winRate) || !Number.isFinite(main.winRate)) return null;
  const gap = b.winRate - main.winRate;
  const se = Math.sqrt((b.winRate * (1 - b.winRate)) / b.games + (main.winRate * (1 - main.winRate)) / main.games);
  return gap + 1.96 * se <= -TRAP_POINTS ? { points: -gap } : null;
}
