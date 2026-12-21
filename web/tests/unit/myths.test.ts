// The Kitchen's "Myth or Real?" tab (lib/checks.ts myths, data/checks/myths.py).
import { describe, expect, it } from "vitest";
import { myths } from "@/lib/checks";

describe("Myth or Real?", () => {
  it("has a verdict, games and icons for every claim", () => {
    const list = myths(true);
    expect(list.length).toBeGreaterThanOrEqual(10);
    for (const m of list) {
      expect(["real", "small", "myth", "unclear"]).toContain(m.verdict);
      expect(m.claim.length).toBeGreaterThan(10);
      expect(m.augments.length + m.items.length).toBeGreaterThan(0);
    }
  });

  it("hides augment win-rate points from public viewers but keeps item points", () => {
    const pub = myths(false);
    expect(pub.find((m) => m.id === "bees-stack-passives")?.points).toBeNull();
    expect(pub.find((m) => m.id === "destiny-two-stat")?.points).toBeNull();
    // only item claims keep numbers in public: every claim with points names items and no augment
    for (const m of pub.filter((x) => x.points)) expect(m.augments).toEqual([]);
    expect(pub.find((m) => m.id === "ap-akshan-trap")?.points).not.toBeNull();
    expect(myths(true).find((m) => m.id === "bees-stack-passives")?.points).not.toBeNull();
  });

  it("never names another site in a claim", () => {
    for (const m of myths(true)) expect(m.claim).not.toMatch(/reddit|mayhemmeta|aramhex|lolalytics|\.com/i);
  });
});
