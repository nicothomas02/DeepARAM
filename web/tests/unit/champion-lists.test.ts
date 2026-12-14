import { describe, expect, it } from "vitest";
import { championLists, DRIVEN_SHARE } from "@/lib/champion-lists";
import { championPage } from "@/lib/champion-page";

// All items' No augments | Any augments switch (Nico 2026-12-11): tiles carry the No augments numbers, the Any augments
// ones in `any`, and the augments that lead players to an item as `driver` notes.
describe("All items augment views", () => {
  const ALIASES = ["Zeri", "Aurora", "Ahri", "Lucian"];
  for (const alias of ALIASES)
    it(`${alias}: driven items get Any augments numbers and driver notes`, () => {
      const l = championLists(alias)!;
      const p = championPage(alias)!;
      const tiles = l.items.flatMap((t) => t.rows);
      for (const r of tiles) {
        const src = p.items.find((x) => x.items[0] === r.id)!;
        const a = src.augmentFree;
        if (a?.share) {
          // No augments: the driven players' games and win-rate points out; Any augments: the real numbers.
          expect(r.any).toBeDefined();
          expect(r.any!.winRate).toBeCloseTo(src.winRate, 6);
          expect(r.winRate).toBeCloseTo(src.winRate - a.points / 100, 6);
          expect(r.pickRate).toBeLessThanOrEqual(src.pickRate);
        } else expect(r.winRate).toBe(src.winRate);
        const drivers = (r.notes ?? []).filter((n) => "augment" in n && n.driver);
        if (drivers.length) expect(a!.share).toBeGreaterThanOrEqual(DRIVEN_SHARE);
        expect(drivers.length).toBeLessThanOrEqual(3);
      }
      if (process.env.SHOW)
        console.log(
          alias,
          tiles.filter((r) => r.notes?.some((n) => "augment" in n && n.driver)).map((r) => `${l.info[r.id]?.name}: ${r.notes!.filter((n) => "augment" in n && n.driver).map((n) => ("name" in n ? n.name : "")).join(", ")}`),
        );
    });
});
