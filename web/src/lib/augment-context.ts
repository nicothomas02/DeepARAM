import { readRepoJson } from "./repo-data";

// Per champion x augment context for the champion page's augment chips (components/champion/AugmentChips.tsx), from
// data/estimates/augment_context.json (augment_context.py): the AD/AP/HP an augment adds at level 18 over real builds,
// each form of an augment that rolls one, and the damage-type shift in real games. Read on the server, so only the
// open champion's rows reach the page.

export type AugmentContext = {
  stat?: { ad: number; ap: number; hp: number };
  forms?: { big: { ad: number; ap: number; hp: number }; small: { ah: number; ms: number } };
  builds?: number;
  from?: "holders" | "all";
  /** Share of the champion's damage by type (physical, magic, true), without -> with the augment, real games. */
  mix?: { from: number[]; to: number[]; n: number };
  /** The Simulator's estimates on the champion's most common build (shown with ≈): damage per fight (fraction),
   *  healing and shielding per fight, crowd control seconds, damage-type shares. */
  sim?: { dmg?: number; heal?: number; cc?: number; mix?: { from: number[]; to: number[] } };
};

let cache: Record<string, Record<string, AugmentContext>> | null | undefined;

/** The champion's augment context by augment id, or undefined when there is none. */
export function augmentContext(alias: string): Record<string, AugmentContext> | undefined {
  if (cache === undefined) cache = readRepoJson<{ champions: Record<string, Record<string, AugmentContext>> }>("data/estimates/augment_context.json")?.champions ?? null;
  return cache?.[alias];
}
