import { describe, expect, it } from "vitest";
import { SHOW_AUGMENT_SCORES } from "@/lib/augment-policy";
import { byPicks, publicOrder, augmentScores } from "@/lib/champion-augments";
import { topAugments } from "@/lib/highlights";

// The public pick rate view (Nico 2026-12-14, before the Riot product key application): an augment's DeepScore starts
// from its win rate, so the public site lists augments by pick rate and the owner gets the DeepScore back after sign-in.
describe("augment pick rate view", () => {
  it("lists the home page's augments most picked first", () => {
    const top = topAugments();
    expect(top.length).toBeGreaterThan(0);
    const key = (a: (typeof top)[number]) => (SHOW_AUGMENT_SCORES ? a.deepScore : a.pickRate);
    for (let i = 1; i < top.length; i++) expect(key(top[i - 1])).toBeGreaterThanOrEqual(key(top[i]));
  });

  it("orders a champion's augments by pick rate unless DeepScores are public", () => {
    const order = publicOrder(augmentScores("Yunara"));
    if (!SHOW_AUGMENT_SCORES) expect(order).toBe(byPicks);
    const rows = [
      { id: 1, pickRate: 0.1 },
      { id: 2, pickRate: 0.3 },
    ];
    expect([...rows].sort(byPicks).map((r) => r.id)).toEqual([2, 1]);
  }, 30_000); // scores a champion's augments (seconds on a loaded runner)
});
