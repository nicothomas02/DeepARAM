import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import data from "@/data/item-purpose.json";
import { itemPurpose } from "@/lib/item-purpose";

type Data = {
  roles: Record<
    string,
    {
      shown: string[];
      held_out: number;
      other_patch: number | null;
      damage_alone: number;
    }
  >;
  champions: Record<
    string,
    {
      role: string;
      items: Record<
        string,
        { rank: number; of: number; games: number; best_case?: boolean }
      >;
    }
  >;
};
const D = data as unknown as Data;

describe("what an item is built for", () => {
  it("ranks each champion's items 1..n once", () => {
    for (const c of Object.values(D.champions)) {
      const fitted = Object.values(c.items).filter((e) => !e.best_case);
      const ranks = fitted.map((e) => e.rank).sort((a, b) => a - b);
      expect(ranks).toEqual(ranks.map((_, i) => i + 1));
      expect(fitted.every((e) => e.of === ranks.length)).toBe(true);
      // A best-case item (an upper-bound simulation) is placed among the others without moving their ranks.
      for (const e of Object.values(c.items).filter((e) => e.best_case)) {
        expect(e.of).toBe(ranks.length + 1);
        expect(e.rank).toBeLessThanOrEqual(e.of);
      }
    }
  });

  it("judges a role on its fitted mix only where that beats damage alone", () => {
    for (const [role, r] of Object.entries(D.roles))
      if (
        r.held_out <= r.damage_alone ||
        (r.other_patch ?? 1) <= r.damage_alone
      )
        expect(r.shown, role).toEqual(["damage"]);
  });

  it("lists an item's most frequent holders with their rank", () => {
    const thornmail = itemPurpose(3075);
    expect(thornmail?.champs.length).toBeGreaterThan(0);
    for (const c of thornmail!.champs) expect(c.rank).toBeLessThanOrEqual(c.of);
  });
});
