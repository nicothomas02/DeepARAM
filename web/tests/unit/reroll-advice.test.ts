import { describe, expect, it } from "vitest";
import { OFFER_SLOPE, RULES, offerWeightsFor, partnerOdds, partnerPicks, rankAugments, rerollAdvice, rerolledBetween, roundsOf, screenRound, type Picks } from "@/lib/engine/build-engine";

// Augment reroll review (2026-11-28, thread "Check if reroll advice is right"): the reroll calls checked against the
// app's own card reads (DeepARAM-PC archive/offers.jsonl, 42 single rerolls on 65 screens). The draw model held
// (predicted +0.44 per reroll, realized +0.47); these tests guard the two fixes it led to.

// One champion, 12 Gold augments scored 6.0 down to 0.5 points, plus Back To Basics and Final Form (an ultimate augment).
const gold = Array.from({ length: 12 }, (_, n) => [200 + n, [`G${n}`, "gold"]] as const);
const picks: Picks = {
  augments: Object.fromEntries([...gold.map(([id, a]) => [String(id), [...a]]), ["1004", ["Back To Basics", "gold"]], ["1500", ["Final Form", "gold"]]]),
  champions: {
    Ashe: [
      ...Array.from({ length: 12 }, (_, n) => [200 + n, 0.06 - n * 0.005, 50, 0, 0.5, 0.12 - n * 0.01] as [number, number, number, number, number, number]),
      [1004, 0.02, 50, 0, 0.5, 0.05],
      [1500, 0.09, 50, 0, 0.5, 0.05],
    ],
  },
  pairs: {},
  styles: {},
} as unknown as Picks;

describe("reroll advice", () => {
  it("never keeps a card that conflicts with what you took (rerollConflicts)", () => {
    const taken = [1004]; // Back To Basics: Final Form's ultimate is sealed
    const ranked = rankAugments(picks, "Ashe", taken);
    expect(ranked.find((a) => a.id === 1500)?.conflict).toBeTruthy();
    // Final Form has the top raw score (9.0) but can't work; G5 (3.5) is the card to keep
    const offered = [1500, 205, 210].map((id) => ranked.find((a) => a.id === id)!);
    const r = rerollAdvice(picks, ranked, offered, taken)!;
    expect(r.best).toBe(205);
    expect(r.cards?.[1500]).toBe("reroll");
    expect(r.cards?.[205]).toBe("take");
  });

  it("the best card waits for the other cards' rerolls (rerollOrder)", () => {
    // weakBestNow (below) calls this weak screen's best-card reroll at once; this test checks the order on its own
    RULES.weakBestNow.on = false;
    try {
      rerollOrderCase();
    } finally {
      RULES.weakBestNow.on = true;
    }
  });

  it("a best card below the average draw says Reroll at once, judged by score gap, not rank (weakBestNow, Nico 2026-12-10)", () => {
    const ranked = rankAugments(picks, "Ashe", []);
    // G9 (1.5) against a pool averaging about 4: the best card's reroll is called while the other two still have theirs
    const weak = [209, 210, 211].map((id) => ranked.find((a) => a.id === id)!);
    expect(rerollAdvice(picks, ranked, weak, [])!.cards).toEqual({ 209: "reroll", 210: "reroll", 211: "reroll" });
    // G1 (5.5) sits above the average draw: it still waits for the others (rerollOrder)
    const strong = [201, 210, 211].map((id) => ranked.find((a) => a.id === id)!);
    expect(rerollAdvice(picks, ranked, strong, [])!.cards?.[201]).toBe("take");
    // not on the last screen (three augments taken): the burn is free there and the order call stays as it was
    const takenLast = [1004, 200, 201];
    const rankedLast = rankAugments(picks, "Ashe", takenLast);
    const last = [209, 210, 211].map((id) => rankedLast.find((a) => a.id === id)!);
    expect(rerollAdvice(picks, rankedLast, last, takenLast)!.cards?.[209]).toBe("take");
    // off: the best card says Take until the others used their rerolls
    RULES.weakBestNow.on = false;
    try {
      expect(rerollAdvice(picks, ranked, weak, [])!.cards?.[209]).toBe("take");
    } finally {
      RULES.weakBestNow.on = true;
    }
  });

  function rerollOrderCase() {
    const ranked = rankAugments(picks, "Ashe", []);
    // G9 (1.5) is the best of three weak cards: rerolling it is worth it, but only after the other two are rerolled
    const offered = [209, 210, 211].map((id) => ranked.find((a) => a.id === id)!);
    const first = rerollAdvice(picks, ranked, offered, [])!;
    expect(first.best).toBe(209);
    expect(first.cards).toEqual({ 209: "take", 210: "reroll", 211: "reroll" });
    expect(first.card).not.toBe(209);
    // both others rerolled into weak cards: now the best card's own reroll is called
    const after = rerollAdvice(picks, ranked, offered, [], { rerolled: [210, 211] })!;
    expect(after.cards?.[209]).toBe("reroll");
    expect(after.card).toBe(209);
    // off: the old call (the best card said Reroll while the others still had theirs)
    RULES.rerollOrder.on = false;
    try {
      expect(rerollAdvice(picks, ranked, offered, [])!.cards?.[209]).toBe("reroll");
    } finally {
      RULES.rerollOrder.on = true;
    }
  }

  it("a hacked Command Line screen: the upgraded first reroll goes on the weakest card (hackedWeakest, Nico 2026-11-29)", () => {
    const p = { ...picks, augments: { ...picks.augments, ...Object.fromEntries(Array.from({ length: 6 }, (_, n) => [String(400 + n), [`P${n}`, "prismatic"]])) },
      champions: { Ashe: [...picks.champions.Ashe, ...Array.from({ length: 6 }, (_, n) => [400 + n, 0.12 - n * 0.005] as [number, number])] } } as unknown as Picks;
    const ranked = rankAugments(p, "Ashe", []);
    const offered = [209, 210, 211].map((id) => ranked.find((a) => a.id === id)!);
    const r = rerollAdvice(p, ranked, offered, [], { headliner: "Command Line" })!;
    expect(r.hacked).toBe(true);
    // 209 is the best of the three, 211 the weakest: only 211 says Reroll, 209 Take, 210 waits for the upgraded draw
    expect(r.cards).toEqual({ 209: "take", 211: "reroll" });
  });

  it("offer weights follow pick-rate percentile, only with the champion given (offerWeights, Nico chose 2026-11-28)", () => {
    expect(RULES.offerWeights.on).toBe(true);
    expect(offerWeightsFor(picks)(200)).toBe(1);
    const w = offerWeightsFor(picks, "Ashe");
    // G0 has the highest pick rate of the 14 Gold rows, G11 the lowest
    expect(w(200)).toBeGreaterThan(1);
    expect(w(211)).toBeLessThan(1);
    expect(w(200) - w(211)).toBeLessThanOrEqual(OFFER_SLOPE + 1e-9);
    // weighting toward the stronger (more picked) augments raises the expected reroll
    const ranked = rankAugments(picks, "Ashe", []);
    const offered = [209, 210, 211].map((id) => ranked.find((a) => a.id === id)!);
    const on = rerollAdvice(picks, ranked, offered, [], { champ: "Ashe", rerolled: [210, 211] })!;
    const even = rerollAdvice(picks, ranked, offered, [], { rerolled: [210, 211] })!;
    expect(on.gain).toBeGreaterThan(even.gain);
  });

  it("a combo partner's odds follow its offer weight (offerWeights in partnerOdds)", () => {
    // 60 Gold augments, so the chance a partner is shown stays under the combo cap; G0 is the most picked, G59 the least
    const many = Array.from({ length: 60 }, (_, n) => 600 + n);
    const p = {
      augments: Object.fromEntries(many.map((id, n) => [String(id), [`G${n}`, "gold"]])),
      champions: { Ashe: many.map((id, n) => [id, 0.05, 50, 0, 0.5, 0.06 - n * 0.001]) },
      pairs: { Ashe: [[610, 600, 5], [611, 659, 5]] },
      styles: {},
    } as unknown as Picks;
    const taken = [620, 621]; // one regular screen left
    const pot = () => Object.fromEntries(rankAugments(p, "Ashe", taken, { tier: "gold" }).map((a) => [a.id, a.potential]));
    const on = pot();
    RULES.offerWeights.on = false;
    let even: Record<number, number>;
    try { even = pot(); } finally { RULES.offerWeights.on = true; }
    expect(even[610]).toBeCloseTo(even[611], 9);
    expect(on[610]).toBeGreaterThan(even[610]); // popular partner: offered more often
    expect(on[611]).toBeLessThan(even[611]); // rare partner: offered less often
  });

  it("tracks every card rerolled between two reads, also two at once (rerolledBetween)", () => {
    expect(rerolledBetween([1, 2, 3], [1, 2, 4])).toEqual([3, 4]);
    // Briar's first screen, 2026-11-28: Clown College kept, two cards rerolled before the next read
    expect(rerolledBetween([1, 2, 3], [1, 5, 6]).sort()).toEqual([2, 3, 5, 6]);
    expect(rerolledBetween([1, 2, 3], [4, 5, 6])).toEqual([]); // a new screen
    expect(rerolledBetween([1, 2, 3], [1, 2, 3])).toEqual([]);
    expect(rerolledBetween([], [1, 2, 3])).toEqual([]);
    expect(rerolledBetween([1, 2, 3, 4], [1, 2, 3, 9])).toEqual([4, 9]); // Maestro's 4 cards
  });

  it("draws and combo odds follow the rounds an augment can be offered in (roundGates)", () => {
    // Phenomenal Evil is only offered on the first two screens, Bread And Jam only on the last two (augment-rounds.json)
    const rp: Picks = {
      augments: { "1": ["Phenomenal Evil", "gold"], "2": ["Bread And Jam", "gold"], "3": ["A", "gold"], "4": ["B", "gold"], "5": ["C", "gold"], "6": ["D", "gold"], "7": ["E", "gold"], "8": ["F", "gold"], "9": ["G", "gold"], "10": ["H", "gold"] },
      champions: { Lux: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((id) => [id, 0.06 - id * 0.005, 50, 0, 0.5, 0.1] as [number, number, number, number, number, number]) },
      pairs: {}, styles: {},
    } as unknown as Picks;
    expect(roundsOf(rp, 1)).toEqual([1, 2]);
    expect(roundsOf(rp, 3)).toBeUndefined();
    expect(screenRound(0)).toBe(1);
    expect(screenRound(2)).toBe(3);
    expect(screenRound(2, { extraScreen: true })).toBeNull();
    // picks left that can still show it: on the first screen, Phenomenal Evil only the second; from the second, none
    expect(partnerPicks(0, "gold", { rounds: [1, 2] })).toBe(1);
    expect(partnerPicks(1, "gold", { rounds: [1, 2] })).toBe(0);
    expect(partnerPicks(1, "gold", { rounds: [3, 4] })).toBe(2);
    expect(partnerOdds(1, "gold", 10, { rounds: [1, 2] })).toBe(0);
    expect(partnerOdds(1, "gold", 10, { rounds: [3, 4] })).toBeCloseTo(partnerOdds(1, "gold", 10), 12);
    // a screen's draw pool holds only its round's augments: round 1 draws 6 of the 7 gold cards not on screen (no
    // Bread And Jam), round 3 another 6 (no Phenomenal Evil)
    const offered = [6, 7, 8].map((id) => ({ id }));
    const r1 = rerollAdvice(rp, rankAugments(rp, "Lux", []), offered, [])!;
    const r3 = rerollAdvice(rp, rankAugments(rp, "Lux", [91, 92]), offered, [91, 92])!;
    // Phenomenal Evil (the best card in the pool) beats the offered best only in round 1; Bread And Jam only in round 3
    expect(r1.beats).toBeCloseTo(4 / 6, 9); // pool: 1,3,4,5 beat the best offered card (6); Bread And Jam is out
    expect(r3.beats).toBeCloseTo(4 / 6, 9); // pool: 2,3,4,5 beat it; Phenomenal Evil is out
    RULES.roundGates.on = false;
    try {
      const all = rerollAdvice(rp, rankAugments(rp, "Lux", [91, 92]), offered, [91, 92])!;
      expect(all.beats).toBeCloseTo(5 / 7, 9);
    } finally {
      RULES.roundGates.on = true;
    }
  });
});
