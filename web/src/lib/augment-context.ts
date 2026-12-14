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

/** The champion's augment context by augment id, or undefined when there is none. The damage-type shift measured in
 *  real games (`mix`) and how many real builds the stats average over (`builds`, `from`) are counted in the owner's
 *  recorded lobbies, so they never reach the public page (Nico 2026-12-14); the Simulator's estimates stay. */
export function augmentContext(alias: string): Record<string, AugmentContext> | undefined {
  if (cache === undefined) cache = readRepoJson<{ champions: Record<string, Record<string, AugmentContext>> }>("data/estimates/augment_context.json")?.champions ?? null;
  const rows = cache?.[alias];
  if (!rows) return undefined;
  return Object.fromEntries(
    Object.entries(rows).map(([id, c]) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { mix, builds, from, ...rest } = c;
      return [id, rest];
    }),
  );
}
