import "server-only";
import championIds from "@/data/champion-ids.json";
import gritStacks from "@/data/grit-stacks.json";
import augmentNames from "@/data/augment-names.json";
import { pairPoints } from "./pair-points";
import { readRepoJson } from "./repo-data";
import type { SynergyPair } from "./synergy-picks";
import { pairVerdict, realPairs } from "./real-pairs";

// Augment pairs worth more or less together than apart on one champion, in win-rate points. Real games set the points
// (lib/pair-points.ts, Nico 2026-12-22 "Real results first"): in a held-out test they picked better cards than the hand
// rules on 172 of 173 champions (research/synergy-scan/pair_policy.py). The hand rules
// (data/estimates/augment_synergy.py: confirmed mechanics, augment_synergy_rules.json) give the reason a pair works, and
// the points only where games are thin. Pairs only the Simulator found are left out (Nico 2026-11-20).
// The champion page's augment table re-ranks with them once a visitor marks the augments they took
// (lib/synergy-picks.ts), and the apps rank offers with them (lib/augment-picks.ts).
// A rule bonus whose two augments the Simulator models exactly is sized by it ("measured", capped at the rule's
// points, dropped under 0.15; Nico's card 2026-12-11 "Shrink verified pairs").

type Data = {
  champions: Record<string, { a: number; b: number; points?: number; a_first?: number; b_first?: number; source: "sim" | "rule" | "order" | "measured"; why?: string }[]>;
};

/** A real result smaller than this is worth nothing: the pair is left out, whatever a hand rule says. */
const REAL_MIN = 0.3;

// Outlaw's Grit gives a stack per dash or blink, up to 5 (wiki), so its hand rules count by the stacks the kit holds
// (data/estimates/grit_stacks.py). Real results are the champion's own already.
const GRIT = new Set(Object.entries(augmentNames as Record<string, string>).flatMap(([id, n]) => (n === "Outlaw's Grit" ? [Number(id)] : [])));
const STACKS = (gritStacks as { champions: Record<string, { stacks: number }> }).champions;

// Re-tested on Mayhem games as the archive grows (data/estimates/pair_check.py, Nico approved 2026-11-25): a pair
// whose holders do clearly worse than its two augments alone is pruned.
type PairCheck = { pairs: { ids?: number[]; verdict: string }[] };
let pruned: Set<string> | null = null;
let ruleRows: Data["champions"] | null = null; // read once: every champion page and feed row asks for its own
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const champKey = (alias: string) => alias.toLowerCase().replace(/[^a-z]/g, "");
const pairKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** The champion's pairs whose augments are both in `ids` (the augments its players take). */
export function augmentSynergy(alias: string, ids: Iterable<number>): SynergyPair[] {
  const key = (championIds as Record<string, number>)[alias];
  ruleRows ??= readRepoJson<Data>("data/estimates/augment_synergy.json")?.champions ?? {};
  const rows = ruleRows[String(key)] ?? [];
  pruned ??= new Set(
    (readRepoJson<PairCheck>("data/estimates/pair_check.json")?.pairs ?? []).filter((p) => p.verdict === "prune" && p.ids?.length === 2).map((p) => pairKey(p.ids![0], p.ids![1])),
  );
  const have = new Set(ids);
  // Clear pairs (lib/real-pairs.ts, 1,000+ games, whole range a point past zero): "proven" marks a rule they back.
  const real = realPairs(alias);
  const backed = (r: (typeof rows)[number]) => {
    const v = pairVerdict(real.get(pairKey(r.a, r.b)));
    const sign = Math.sign(r.source === "order" ? Math.max(r.a_first ?? 0, r.b_first ?? 0) : (r.points ?? 0));
    return !v || !sign ? undefined : (v === "proven") === sign > 0;
  };
  const games = new Map(pairPoints(alias).map(([a, b, p]) => [pairKey(a, b), p]));
  const stacks = STACKS[champKey(alias)]?.stacks ?? 5;
  const out: SynergyPair[] = [];
  const ruled = new Set<string>();
  for (const r of rows) {
    const key = pairKey(r.a, r.b);
    if (!have.has(r.a) || !have.has(r.b) || (r.source === "sim" && !r.why)) continue;
    const hand = r.source === "order" ? Math.max(r.a_first ?? 0, r.b_first ?? 0) : (r.points ?? 0);
    const p = games.get(key);
    if (p !== undefined) {
      // The rule's reason stays only when games go its way; otherwise the pair is what games say, with no reason.
      if (Math.sign(p) !== Math.sign(hand) || Math.abs(p) < REAL_MIN) continue;
      ruled.add(key);
      // Pick order moves the points around the pair's real result by as much as the rule has it.
      const by = ((r.a_first ?? 0) - (r.b_first ?? 0)) / 2;
      out.push({
        a: r.a,
        b: r.b,
        points: p,
        rule: true,
        ...(r.source === "order" ? { order: [r1(p + by), r1(p - by)] as [number, number] } : {}),
        ...(r.why ? { why: r.why } : {}),
        ...(backed(r) ? { proven: true } : {}),
      });
      continue;
    }
    if (pruned.has(key) || backed(r) === false) continue;
    const scale = GRIT.has(r.a) || GRIT.has(r.b) ? stacks / 5 : 1;
    if (!scale) continue;
    out.push({
      a: r.a,
      b: r.b,
      points: r2((r.points ?? 0) * scale),
      rule: true,
      ...(r.source === "order" ? { order: [r.a_first ?? 0, r.b_first ?? 0] as [number, number] } : {}),
      ...(r.why ? { why: r.why } : {}),
      ...(backed(r) ? { proven: true } : {}),
    });
  }
  for (const [a, b, p] of pairPoints(alias))
    if (have.has(a) && have.has(b) && Math.abs(p) >= REAL_MIN && !ruled.has(pairKey(a, b))) out.push({ a, b, points: p, rule: false, real: true });
  return out;
}
