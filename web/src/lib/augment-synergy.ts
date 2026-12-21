import "server-only";
import championIds from "@/data/champion-ids.json";
import { readRepoJson } from "./repo-data";
import type { SynergyPair } from "./synergy-picks";
import { pairVerdict, realPairs } from "./real-pairs";

// Augment pairs that feed each other on one champion (data/estimates/augment_synergy.py, estimated): the Simulator's
// gain of the pair over the two alone, in win-rate points, plus confirmed mechanics (augment_synergy_rules.json).
// The champion page's augment table re-ranks with them once a visitor marks the augments they took
// (lib/synergy-picks.ts). Only confirmed mechanics (augment_synergy_rules.json) count: the Simulator doesn't play
// like a real game yet, so pairs only it found are left out (Nico 2026-11-20: the Simulator is a fun tool for now).
// A rule bonus whose two augments the Simulator models exactly is sized by it ("measured", capped at the rule's
// points, dropped under 0.15; Nico's card 2026-12-11 "Shrink verified pairs").

type Data = {
  champions: Record<string, { a: number; b: number; points?: number; a_first?: number; b_first?: number; source: "sim" | "rule" | "order" | "measured"; why?: string }[]>;
};

// Re-tested on Mayhem games as the archive grows (data/estimates/pair_check.py, Nico approved 2026-11-25): a pair
// whose holders do clearly worse than its two augments alone is pruned.
type PairCheck = { pairs: { ids?: number[]; verdict: string }[] };
let pruned: Set<string> | null = null;
const pairKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** The champion's synergy pairs whose augments are both in `ids` (the augments its players take). */
export function augmentSynergy(alias: string, ids: Iterable<number>): SynergyPair[] {
  const key = (championIds as Record<string, number>)[alias];
  const rows = readRepoJson<Data>("data/estimates/augment_synergy.json")?.champions[String(key)] ?? [];
  pruned ??= new Set(
    (readRepoJson<PairCheck>("data/estimates/pair_check.json")?.pairs ?? []).filter((p) => p.verdict === "prune" && p.ids?.length === 2).map((p) => pairKey(p.ids![0], p.ids![1])),
  );
  const have = new Set(ids);
  // Real pair results on this champion (lib/real-pairs.ts, Nico 2026-12-21): a pair whose real games clearly go the
  // other way from the rule (a bonus that clashes, an overlap that works) is dropped (data first); one they clearly
  // back is marked proven.
  const real = realPairs(alias);
  const backed = (r: (typeof rows)[number]) => {
    const v = pairVerdict(real.get(pairKey(r.a, r.b)));
    const sign = Math.sign(r.source === "order" ? Math.max(r.a_first ?? 0, r.b_first ?? 0) : (r.points ?? 0));
    return !v || !sign ? undefined : (v === "proven") === sign > 0;
  };
  return rows
    .filter((r) => have.has(r.a) && have.has(r.b) && (r.source !== "sim" || !!r.why) && !pruned!.has(pairKey(r.a, r.b)))
    .filter((r) => backed(r) !== false)
    .map((r) => ({
      a: r.a,
      b: r.b,
      points: r.points ?? 0,
      rule: r.source !== "sim" || !!r.why,
      ...(r.source === "order" ? { order: [r.a_first ?? 0, r.b_first ?? 0] as [number, number] } : {}),
      ...(r.why ? { why: r.why } : {}),
      ...(backed(r) ? { proven: true } : {}),
    }));
}
