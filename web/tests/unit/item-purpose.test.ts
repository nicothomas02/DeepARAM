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
      items: Record<string, { rank: number; of: number; games: number }>;
    }
  >;
};
const D = data as unknown as Data;

describe("what an item is built for", () => {
  it("ranks each champion's items 1..n once", () => {
    for (const c of Object.values(D.champions)) {
      const ranks = Object.values(c.items)
        .map((e) => e.rank)
        .sort((a, b) => a - b);
      expect(ranks).toEqual(ranks.map((_, i) => i + 1));
      expect(Object.values(c.items).every((e) => e.of === ranks.length)).toBe(
        true,
      );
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
